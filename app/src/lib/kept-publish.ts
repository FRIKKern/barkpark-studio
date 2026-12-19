import {COMMENT_TYPE} from './comment-threads.ts'
import {approvedPublish} from './publish-review.ts'

// I6014 on Barkpark Core #37156 (publish approval, Option B). Barkpark publishes a stored
// draft only with its signed review confirmed (`publishApproval: {review, confirm: true}`);
// a publish that names only the document (id and type) is refused with 428. Its one exception
// (Barkpark's PublishBatch.start): a request of exactly a `create` and the `publish` of that
// same new document, which publishes a first version no one else could have touched.
//
// Two rules here, pure (no server, no React), used by every studio door to /v1/data/mutate:
//
//   1. publishRefusal: a publish with no confirmed approval is never forwarded. An older
//      Barkpark (before publish review) would publish an editor's draft unreviewed, and would
//      take a `create` over an id that is already published (it does not prove the document
//      new): the studio refuses it with 428 itself (routes/api/mutate.ts, edits.ts mutate).
//      The bare create + publish pair goes only for the studio's own kept types, never for an
//      editor's document. The direct publish (`{createOrReplace: doc, publish: true}`) carries
//      no approval at all: it is refused for every type (the kept modules never send it).
//   2. Stored comments can contain another person's edits. Only the publisher can confirm
//      them after seeing the review. Tasks, translation metadata and shared Vision queries
//      still use the server's kept-type review, once per publish.

type Json = string | number | boolean | null | Json[] | {[k: string]: Json}

/** The studio's own kept types: written whole by their own modules, never shown in a document pane. */
export const KEPT_TYPES: ReadonlySet<string> = new Set([COMMENT_TYPE, 'studioTask', 'translation.metadata', 'studioVisionQuery'])

export const APPROVAL_REQUIRED = {error: {code: 'publish_approval_required', message: 'Review the full document and confirm publication.'}} as const

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** A publish mutation's body, or null for any other mutation. */
const publishOf = (m: unknown): Record<string, unknown> | null => (isPlain(m) && isPlain(m.publish) ? m.publish : null)
/**
 * Barkpark's direct publish: `{createOrReplace: doc, publish: true}` lands `doc` on the published
 * row in one write. Any `publish` key beside the document (`createOrReplace` or any other verb)
 * whose value is not `false` counts, whatever it holds: a boolean, string, number, null or an
 * object that looks like a confirmed approval. A publish mutation is `publish` alone in its
 * object, so a `publish` that is not an object counts there too. Barkpark refuses a flag other
 * than a boolean; the studio refuses every one before that.
 */
const directPublish = (m: unknown) => isPlain(m) && 'publish' in m && m.publish !== false && (!isPlain(m.publish) || Object.keys(m).some((k) => k !== 'publish'))
/** `publishApproval: {review: <signed>, confirm: true}`: the only approval Barkpark takes. */
const confirmed = (p: Record<string, unknown>) => isPlain(p.publishApproval) && p.publishApproval.confirm === true && typeof p.publishApproval.review === 'string' && p.publishApproval.review !== ''
const publishedId = (id: unknown) => (typeof id === 'string' && id ? id.replace(/^drafts\./, '') : null)
/** A kept type's publish with no approval at all: the one kind sendKept asks a review for. */
const keptBare = (p: Record<string, unknown>) => p.publishApproval === undefined && typeof p.id === 'string' && typeof p.type === 'string' && p.type !== COMMENT_TYPE && KEPT_TYPES.has(p.type)

/**
 * Barkpark's atomic birth (PublishBatch.start) of a kept document: exactly two mutations, a
 * `create` and then the `publish` of that same document, each alone in its mutation, of one of
 * the studio's kept types. Nothing before, after or between. Never an editor's document: an
 * older Barkpark takes a `create` over an id that is published only (it writes a draft beside
 * it) and the bare publish would then replace that published document unreviewed.
 */
export function atomicBirth(mutations: readonly unknown[]): boolean {
  if (mutations.length !== 2) return false
  const [c, p] = mutations
  if (!isPlain(c) || !isPlain(p) || Object.keys(c).length !== 1 || Object.keys(p).length !== 1 || !isPlain(c.create)) return false
  const pub = publishOf(p)
  const id = publishedId(c.create._id)
  return !!pub && !!id && id === publishedId(pub.id) && c.create._type === pub.type && typeof pub.type === 'string' && KEPT_TYPES.has(pub.type)
}

/**
 * Why the studio will not forward `mutations` (428 publish_approval_required), or null: it may
 * go. Every publish needs its confirmed approval, unless the request is a kept type's atomic
 * birth. With `kept`, sendKept may review other kept types, never a stored comment.
 * An unconfirmed approval (`confirm` not `true`) is refused as a missing one, and a direct
 * publish (`createOrReplace` with any `publish` but `false`, which has no place for an approval) always.
 */
export function publishRefusal(mutations: readonly unknown[], {kept = false}: {kept?: boolean} = {}): {status: 428; body: typeof APPROVAL_REQUIRED} | null {
  if (mutations.some(directPublish)) return {status: 428, body: APPROVAL_REQUIRED}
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

/** Non-comment kept types only. A stale approval ends the request. */
async function publishStored(id: string, type: string, bare: Json, io: KeptIo): Promise<Response> {
  const asked = await io.review({id, type})
  // A Barkpark from before publish review has no such route.
  if (asked.status === 404) return io.send([bare])
  if (!asked.ok) return asked
  const signed = await signedOf(asked)
  if (!signed) return unreadable()
  return io.send([approvedPublish({id, type, review: signed}) as unknown as Json])
}

/**
 * Forward confirmed publishes unchanged. Only non-comment kept types get server reviews.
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
