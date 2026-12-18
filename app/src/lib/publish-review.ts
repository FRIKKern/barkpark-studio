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
function stable(v: unknown): string {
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
  if (v === null) return t('(null)')
  if (v === '') return t('(empty text)')
  if (typeof v === 'string') return v
  if (Array.isArray(v) && !v.length) return t('(empty list)')
  if (v && typeof v === 'object' && !Object.keys(v).length) return t('(empty object)')
  return JSON.stringify(v, null, 2)
}

/** Barkpark's answer read strictly: anything without a signed review and a result is no review. */
export function asPublishReview(body: unknown): PublishReview {
  const r = body as Partial<PublishReview> | null
  if (!r || typeof r !== 'object' || typeof r.review !== 'string' || !r.review || typeof r.id !== 'string' || typeof r.type !== 'string' || !r.result || typeof r.result !== 'object' || (r.before !== null && typeof r.before !== 'object')) {
    throw new Error(`publish-review 502: ${JSON.stringify({error: {code: 'publish_review_unreadable', message: 'Barkpark sent no review to confirm.'}})}`)
  }
  return r as PublishReview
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
