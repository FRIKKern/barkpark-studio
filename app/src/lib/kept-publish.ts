import {approvedPublish} from './publish-review.ts'

// I6014 on Barkpark Core #37156 (publish approval, Option B). Barkpark publishes a stored
// draft only with its signed review confirmed (`publishApproval: {review, confirm: true}`);
// a publish that names only the document (id and type) is refused with 428. Its one exception
// (Barkpark's PublishBatch.start): a request of exactly a `create` and the `publish` of that
// same new document, which publishes a first version no one else could have touched.
//
// Two rules here, pure (no server, no React), used by every studio door to /v1/data/mutate:
//
//   1. publishRefusal: a publish with no confirmed approval is never forwarded, outside that
//      atomic birth. An older Barkpark (before publish review) would publish an editor's draft
//      unreviewed: the studio refuses it with 428 itself (routes/api/mutate.ts, edits.ts mutate).
//   2. sendKept: the studio's own kept types (comments, tasks, translation metadata, shared
//      Vision queries) are bookkeeping, never an editor's document: there is no editorial
//      review to show. Their modules keep writing them whole, and each bare publish of one is
//      sent with Barkpark's review of exactly what is stored (or, for a document born in the
//      same request, of exactly what it creates), confirmed by the studio's server. Any other
//      type's bare publish is refused by rule 1 first.

type Json = string | number | boolean | null | Json[] | {[k: string]: Json}

/** The studio's own kept types: written whole by their own modules, never shown in a document pane. */
export const KEPT_TYPES: ReadonlySet<string> = new Set(['studioComment', 'studioTask', 'translation.metadata', 'studioVisionQuery'])

export const APPROVAL_REQUIRED = {error: {code: 'publish_approval_required', message: 'Review the full document and confirm publication.'}} as const

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** A publish mutation's body, or null for any other mutation. */
const publishOf = (m: unknown): Record<string, unknown> | null => (isPlain(m) && isPlain(m.publish) ? m.publish : null)
/** `publishApproval: {review: <signed>, confirm: true}`: the only approval Barkpark takes. */
const confirmed = (p: Record<string, unknown>) => isPlain(p.publishApproval) && p.publishApproval.confirm === true && typeof p.publishApproval.review === 'string' && p.publishApproval.review !== ''
const publishedId = (id: unknown) => (typeof id === 'string' && id ? id.replace(/^drafts\./, '') : null)
/** A kept type's publish with no approval at all: the one kind sendKept asks a review for. */
const keptBare = (p: Record<string, unknown>) => p.publishApproval === undefined && typeof p.id === 'string' && typeof p.type === 'string' && KEPT_TYPES.has(p.type)

/**
 * Barkpark's atomic birth (PublishBatch.start): exactly two mutations, a `create` and then the
 * `publish` of that same document, each alone in its mutation. Nothing before, after or between.
 */
export function atomicBirth(mutations: readonly unknown[]): boolean {
  if (mutations.length !== 2) return false
  const [c, p] = mutations
  if (!isPlain(c) || !isPlain(p) || Object.keys(c).length !== 1 || Object.keys(p).length !== 1 || !isPlain(c.create)) return false
  const pub = publishOf(p)
  const id = publishedId(c.create._id)
  return !!pub && !!id && id === publishedId(pub.id) && c.create._type === pub.type
}

/**
 * Why the studio will not forward `mutations` (428 publish_approval_required), or null: it may
 * go. Every publish needs its confirmed approval, unless the request is Barkpark's atomic birth.
 * With `kept`, a kept type's bare publish may go too: sendKept asks its review first.
 * An unconfirmed approval (`confirm` not `true`) is refused as a missing one.
 */
export function publishRefusal(mutations: readonly unknown[], {kept = false}: {kept?: boolean} = {}): {status: 428; body: typeof APPROVAL_REQUIRED} | null {
  if (atomicBirth(mutations)) return null
  for (const m of mutations) {
    const p = publishOf(m)
    if (!p || confirmed(p) || (kept && keptBare(p))) continue
    return {status: 428, body: APPROVAL_REQUIRED}
  }
  return null
}

/** How sendKept reaches Barkpark: the caller's token, route and dataset. */
export type KeptIo = {
  /** One mutate request to Barkpark with these mutations (the caller's route and dataset). */
  send: (mutations: Json[]) => Promise<Response>
  /** Barkpark's POST /v1/data/publish-review/:dataset with this body (`create`: a document not stored yet). */
  review: (body: {id: string; type: string; create?: Json}) => Promise<Response>
}

/** A stored kept document's review and publish asked again when another write landed in between (409 stale). */
const REVIEW_TRIES = 3

const unreadable = () => Response.json({error: {code: 'publish_review_unreadable', message: 'Barkpark sent no review to confirm.'}}, {status: 502})
async function signedOf(res: Response): Promise<string | null> {
  const body: unknown = await res.json().catch(() => null)
  return isPlain(body) && typeof body.review === 'string' && body.review ? body.review : null
}

/** Does `m` name document `id` (any verb: create, patch, delete, publish …)? */
const names = (m: unknown, id: string) => isPlain(m) && Object.values(m).some((v) => isPlain(v) && (publishedId(v.id) === id || publishedId(v._id) === id))

/**
 * The document a kept publish at `i` publishes if it is born in this same request: a
 * `create` (or `createIfNotExists`) of it before the publish, and nothing else naming it.
 */
function bornIn(batch: readonly unknown[], i: number, id: string, type: string): {doc: Json; ifNotExists: boolean} | null {
  const at = batch.findIndex((m, j) => j < i && isPlain(m) && ['create', 'createIfNotExists'].some((k) => isPlain(m[k]) && publishedId((m[k] as Record<string, unknown>)._id) === id && (m[k] as Record<string, unknown>)._type === type))
  if (at < 0 || batch.some((m, j) => j !== at && j !== i && names(m, id))) return null
  const m = batch[at] as Record<string, Json>
  return 'create' in m ? {doc: m.create!, ifNotExists: false} : {doc: m.createIfNotExists!, ifNotExists: true}
}

/** Publish one kept document as stored now: its review, then that review confirmed. */
async function publishStored(id: string, type: string, bare: Json, io: KeptIo): Promise<Response> {
  let res: Response | undefined
  for (let tries = 0; tries < REVIEW_TRIES; tries++) {
    const asked = await io.review({id, type})
    // A Barkpark from before publish review has no such route: it takes the publish as it always did.
    if (asked.status === 404) return io.send([bare])
    if (!asked.ok) return asked
    const signed = await signedOf(asked)
    if (!signed) return unreadable()
    res = await io.send([approvedPublish({id, type, review: signed}) as unknown as Json])
    // Another write to it landed between the review and the publish: review what is stored now.
    if (res.status !== 409) return res
  }
  return res!
}

/**
 * Send `mutations` to Barkpark with every bare publish of a kept type confirmed (rule 2 above).
 * Anything rule 1 refuses is answered 428 here and nothing is sent. Barkpark's atomic birth, and
 * a request with no bare publish, go as they are, in one request. A kept document born in the
 * request is reviewed as it is created (Barkpark's `create` review), so the request stays one
 * transaction. A kept document that already exists is written first (the rest of the request,
 * in one transaction, its fences included), then reviewed as stored and published with that
 * review: one answer is returned, the publishes' results after the writes'.
 */
export async function sendKept(mutations: Json[], io: KeptIo): Promise<Response> {
  const refusal = publishRefusal(mutations, {kept: true})
  if (refusal) return Response.json(refusal.body, {status: refusal.status})
  const bareAt = (m: unknown) => {
    const p = publishOf(m)
    return p && !confirmed(p) ? (p as {id: string; type: string}) : null
  }
  if (atomicBirth(mutations) || !mutations.some(bareAt)) return io.send(mutations)

  const batch: (Json | undefined)[] = [...mutations]
  const stored: {id: string; type: string; bare: Json}[] = []
  for (const [i, m] of mutations.entries()) {
    const p = bareAt(m)
    if (!p) continue
    const id = publishedId(p.id)!
    const born = bornIn(mutations, i, id, p.type)
    if (!born) {
      stored.push({id, type: p.type, bare: m})
      batch[i] = undefined
      continue
    }
    const asked = await io.review({id, type: p.type, create: born.doc})
    if (asked.ok) {
      const signed = await signedOf(asked)
      if (!signed) return unreadable()
      batch[i] = approvedPublish({id, type: p.type, review: signed}) as unknown as Json
      continue
    }
    // An older Barkpark (no review route), or a createIfNotExists of a document already
    // published (Barkpark answers that pair as a no-op): the publish goes as it was, and
    // Barkpark decides. Anything else is refused as Barkpark answered.
    if (asked.status === 404 || (asked.status === 409 && born.ifNotExists)) continue
    return asked
  }

  const writes = batch.filter((m): m is Json => m !== undefined)
  let body: {[k: string]: Json} = {}
  const results: Json[] = []
  if (writes.length) {
    const res = await io.send(writes)
    if (!res.ok || !stored.length) return res
    body = ((await res.json().catch(() => ({}))) ?? {}) as {[k: string]: Json}
    if (Array.isArray(body.results)) results.push(...body.results)
  }
  for (const {id, type, bare} of stored) {
    const res = await publishStored(id, type, bare, io)
    if (!res.ok) return res
    const got = ((await res.json().catch(() => ({}))) ?? {}) as {[k: string]: Json}
    if (Array.isArray(got.results)) results.push(...got.results)
    body = {...body, ...got}
  }
  return Response.json({...body, results})
}
