/**
 * I6014 (Option B): a publish promotes the whole draft, other editors' edits and deletions
 * too, so the publisher sees all of it first. Barkpark's publish-review answers with the
 * full public `result`, the published version it replaces (`before`, null on a first
 * publication) and a signed `review`. Only an explicit confirmation of that displayed
 * review sends the publish, with `publishApproval: {review, confirm: true}`
 * (Barkpark docs/contracts/publish-approval.md). A 409 (stale review), 428 (no
 * confirmation) or 412 (revision precondition) is never retried: the draft stays as it is,
 * a fresh review is shown and waits for a new confirmation.
 *
 * Pure: no server, no React. The server call is edits.ts's `requestPublishReview`.
 */

/** One version as Barkpark reviews it: the title column and the content object. */
export type ReviewedValues = {title?: unknown; content?: Record<string, unknown> | null}

/** Barkpark's publish-review answer, kept whole with what the dialog shows. */
export type PublishReview = {
  id: string
  publicId?: string
  type: string
  draftRevision: string | null
  draftHash: string
  publishedRevision: string | null
  diffDigest: string
  before: ReviewedValues | null
  result: ReviewedValues
  /** Opaque, signed. Sent back only on an explicit confirmation; dropped on cancel. */
  review: string
}

/** A value in one version: absent (no key) is not null, and null is not empty. */
export type Slot = {present: false} | {present: true; value: unknown}

export type ReviewChange = {path: string; kind: 'added' | 'removed' | 'changed'; before: Slot; after: Slot}
export type ReviewRow = {path: string; after: Slot; change: ReviewChange | null}

const absent: Slot = {present: false}
const slotOf = (obj: Record<string, unknown> | null | undefined, key: string): Slot => (obj && Object.prototype.hasOwnProperty.call(obj, key) ? {present: true, value: obj[key]} : absent)

/** Stable JSON: key order never reads as a change. */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`
  return JSON.stringify(v) ?? 'undefined'
}

const sameSlot = (a: Slot, b: Slot) => a.present === b.present && (!a.present || stable(a.value) === stable((b as {value: unknown}).value))

/** The title column's path in a review (a content key may be called "title" too). */
export const TITLE_PATH = '@title'

/** The title, then every content key in either version (the union: removed keys too), sorted. */
function pairs(before: ReviewedValues | null, result: ReviewedValues): [string, Slot, Slot][] {
  const b = before?.content ?? null
  const r = result.content ?? null
  const keys = [...new Set([...Object.keys(b ?? {}), ...Object.keys(r ?? {})])].sort()
  return [
    [TITLE_PATH, before ? slotOf(before as Record<string, unknown>, 'title') : absent, slotOf(result as Record<string, unknown>, 'title')],
    ...keys.map((k): [string, Slot, Slot] => [k, before ? slotOf(b, k) : absent, slotOf(r, k)]),
  ]
}

/**
 * Every difference between the published version and the result, field by field. A
 * first publication (no `before`) lists every field of the result as added.
 */
export function reviewChanges(review: Pick<PublishReview, 'before' | 'result'>): ReviewChange[] {
  return pairs(review.before, review.result)
    .filter(([, b, a]) => !sameSlot(b, a))
    .map(([path, before, after]) => ({path, before, after, kind: !before.present ? 'added' : !after.present ? 'removed' : 'changed'}))
}

/** The whole public result, field by field, each with its change if it has one; removed fields last. */
export function reviewRows(review: Pick<PublishReview, 'before' | 'result'>): ReviewRow[] {
  const changes = new Map(reviewChanges(review).map((c) => [c.path, c]))
  const rows = pairs(review.before, review.result).map(([path, , after]) => ({path, after, change: changes.get(path) ?? null}))
  return [...rows.filter((r) => r.after.present), ...rows.filter((r) => !r.after.present && r.change)]
}

/** A slot in words that keep absent, null and empty apart. */
export function showSlot(s: Slot, t: (s: string) => string = (x) => x): string {
  if (!s.present) return t('(not set)')
  const v = s.value
  if (v === null) return t('(no value)')
  if (v === '') return t('(empty text)')
  if (typeof v === 'string') return v
  if (Array.isArray(v) && !v.length) return t('(empty list)')
  if (v && typeof v === 'object' && !Object.keys(v).length) return t('(empty object)')
  return JSON.stringify(v, null, 2)
}

/** The document a review was asked for: an answer about any other is no review of it. */
export type ReviewIdentity = {id: string; type: string; dataset?: string}

const isPlain = (v: unknown): v is Record<string, unknown> => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false
  const proto = Object.getPrototypeOf(v)
  return proto === Object.prototype || proto === null
}
const isText = (v: unknown): v is string => typeof v === 'string' && v !== ''
/** One version as reviewed: a plain object whose content is a plain object (the title may be null). */
const isValues = (v: unknown): v is ReviewedValues => isPlain(v) && isPlain(v.content) && (v.title === undefined || v.title === null || typeof v.title === 'string')

/**
 * A Barkpark from before publish review has no `/v1/data/publish-review/:dataset`: its
 * catch-all answers 404 ("document not found"), a proxy a bare 404. Never read as a missing
 * document and never a way round the review: nothing is published or scheduled, and the
 * editor is told the server needs an update (plain-reason.ts says it in their language).
 */
export const REVIEW_UNSUPPORTED = 'publish_review_unsupported'
export const REVIEW_UNSUPPORTED_MESSAGE = 'This Barkpark server cannot show a publish review yet, so nothing was published. Barkpark needs an update before you can publish from this studio.'

/**
 * A refused publish-review request as the error thrown: `publish-review <status>: {error}`.
 * A 404 is always the unsupported code, whatever body came with it.
 */
export function reviewRequestFailure(status: number, body: unknown): Error {
  if (status === 404) return new Error(`publish-review 404: ${JSON.stringify({error: {code: REVIEW_UNSUPPORTED, message: REVIEW_UNSUPPORTED_MESSAGE}})}`)
  const error = isPlain(body) && isPlain(body.error) ? body.error : undefined
  const {hint: _, ...short} = error ?? {}
  return new Error(`publish-review ${status}: ${JSON.stringify(error ? {error: short} : body).slice(0, 600)}`)
}

const unreadable = (code: string, message: string) => new Error(`publish-review 502: ${JSON.stringify({error: {code, message}})}`)

/**
 * Barkpark's answer read strictly (docs/contracts/publish-approval.md): a plain object with a
 * signed review, the draft's revision and hash, the published revision (null only with no
 * published version), the diff digest, the whole result and the published version it
 * replaces, about exactly the document asked for. Anything else is no review: confirmation
 * stays off.
 */
export function asPublishReview(body: unknown, want: ReviewIdentity): PublishReview {
  if (!isPlain(body)) throw unreadable('publish_review_unreadable', 'Barkpark sent no review to confirm.')
  const r = body
  const fields =
    isText(r.review) &&
    isText(r.id) &&
    isText(r.type) &&
    isText(r.draftRevision) &&
    isText(r.draftHash) &&
    isText(r.diffDigest) &&
    (r.publishedRevision === null || isText(r.publishedRevision)) &&
    (r.publicId === undefined || r.publicId === null || typeof r.publicId === 'string') &&
    isValues(r.result) &&
    (r.before === null || isValues(r.before)) &&
    // A first publication has neither a published version nor its revision; a replacement has both.
    (r.before === null) === (r.publishedRevision === null)
  if (!fields) throw unreadable('publish_review_unreadable', 'Barkpark sent no review to confirm.')
  if (r.id !== want.id || r.type !== want.type || (r.dataset !== undefined && r.dataset !== want.dataset)) {
    throw unreadable('publish_review_mismatch', 'Barkpark sent a review of another document.')
  }
  return r as unknown as PublishReview
}

/**
 * The server function's answer, read again in the browser: the review together with the
 * dataset the server asked it of, so a review Barkpark scoped to an explicit dataset is held
 * to that same dataset on both sides (the browser does not know the dataset by itself).
 */
export function reviewFromServer(answer: unknown, want: Omit<ReviewIdentity, 'dataset'>): PublishReview {
  if (!isPlain(answer) || !isText(answer.dataset)) throw unreadable('publish_review_unreadable', 'Barkpark sent no review to confirm.')
  return asPublishReview(answer.review, {...want, dataset: answer.dataset})
}

/**
 * A schedule's approval as it reaches the server: a signed review and an explicit
 * `confirm: true`, checked at run time. A missing or false confirmation is refused as
 * Barkpark refuses it (428), never forwarded as a confirmed one.
 */
export function confirmedApproval(d: unknown): {review: string; confirm: true} {
  const a = isPlain(d) ? d.publishApproval : undefined
  if (!isPlain(a) || !isText(a.review) || a.confirm !== true) {
    throw new Error(`schedule 428: ${JSON.stringify({error: {code: 'publish_approval_required', message: 'Review the full document and confirm publication.'}})}`)
  }
  return {review: a.review, confirm: true}
}

/** The publish mutation for a confirmed review: the identity it reviewed and the signed review, nothing else. */
export function approvedPublish(review: Pick<PublishReview, 'id' | 'type' | 'review'>) {
  return {publish: {id: review.id, type: review.type, publishApproval: {review: review.review, confirm: true as const}}}
}

/**
 * Why Barkpark refused a publish for its approval, if it did: `stale` (409
 * publish_review_stale, or 412: the reviewed draft or published base moved), `required`
 * (428: no valid confirmation). Any other refusal (a rule, a plugin's veto) is not one.
 */
export function approvalRefusal(message: string): 'stale' | 'required' | null {
  const status = Number(/^[\w-]+ (\d{3}):/.exec(message)?.[1])
  const code = /"code":"([^"]+)"/.exec(message)?.[1]
  if (code === 'publish_approval_required' || status === 428) return 'required'
  if (code === 'publish_review_stale' || status === 412 || (status === 409 && (code === undefined || code === 'rev_mismatch'))) return 'stale'
  return null
}
