import {describe, expect, it} from 'vitest'
import {approvalRefusal, approvedPublish, asPublishReview, reviewChanges, reviewRows, showSlot, TITLE_PATH, type PublishReview} from './publish-review'

// I6014 (Option B): what Publish shows and sends (Barkpark docs/contracts/publish-approval.md).
const review = (over: Partial<PublishReview> = {}): PublishReview => ({
  id: 'havlys', type: 'event', draftRevision: 'd2', draftHash: 'h', publishedRevision: 'p1', diffDigest: 'x',
  before: {title: 'Havlys', content: {title: 'Havlys', room: 'Sal C', note: 'keep', gone: 'by colleague', blank: '', nil: null}},
  result: {title: 'Havlys', content: {title: 'Havlys', room: 'Sal D', note: 'keep', blank: null, nil: null, added: []}},
  review: 'signed', ...over,
})

describe('publish review: changes', () => {
  it('lists every difference over the union of keys, colleagues’ deletions included, absent / null / empty kept apart', () => {
    const changes = reviewChanges(review())
    expect(changes.map((c) => [c.path, c.kind])).toEqual([['added', 'added'], ['blank', 'changed'], ['gone', 'removed'], ['room', 'changed']])
    const room = changes.find((c) => c.path === 'room')!
    expect([showSlot(room.before), showSlot(room.after)]).toEqual(['Sal C', 'Sal D'])
    const blank = changes.find((c) => c.path === 'blank')!
    expect([showSlot(blank.before), showSlot(blank.after)]).toEqual(['(empty text)', '(null)'])
    expect(showSlot(changes.find((c) => c.path === 'gone')!.after)).toBe('(not set)')
    expect(showSlot(changes.find((c) => c.path === 'added')!.after)).toBe('(empty list)')
  })

  it('shows the whole public result, the pre-existing title and unchanged fields too, removed fields last', () => {
    const rows = reviewRows(review())
    expect(rows.map((r) => [r.path, r.change?.kind ?? null])).toEqual([
      [TITLE_PATH, null], ['added', 'added'], ['blank', 'changed'], ['nil', null], ['note', null], ['room', 'changed'], ['title', null], ['gone', 'removed'],
    ])
    expect(showSlot(rows[0]!.after)).toBe('Havlys')
  })

  it('a first publication (no before) lists the whole document as added', () => {
    const first = review({before: null, publishedRevision: null, result: {title: 'Ny', content: {room: 'Sal C', empty: {}}}})
    expect(reviewChanges(first).map((c) => [c.path, c.kind, showSlot(c.after)])).toEqual([
      [TITLE_PATH, 'added', 'Ny'], ['empty', 'added', '(empty object)'], ['room', 'added', 'Sal C'],
    ])
  })

  it('key order is no change', () => {
    expect(reviewChanges(review({before: {title: 'a', content: {o: {x: 1, y: 2}}}, result: {title: 'a', content: {o: {y: 2, x: 1}}}}))).toEqual([])
  })
})

describe('publish review: what is sent', () => {
  it('the confirmed publish sends the reviewed identity and the signed review, nothing else', () => {
    expect(approvedPublish(review())).toEqual({publish: {id: 'havlys', type: 'event', publishApproval: {review: 'signed', confirm: true}}})
  })

  it('an answer without a signed review or a result is no review', () => {
    expect(() => asPublishReview({...review(), review: ''})).toThrow(/publish-review 502/)
    expect(() => asPublishReview({...review(), result: null})).toThrow(/publish_review_unreadable/)
    expect(asPublishReview(review()).review).toBe('signed')
  })

  it('reads Barkpark’s approval refusals: 409 stale, 428 required, 412 precondition; other refusals are not', () => {
    expect(approvalRefusal('mutate 409: {"error":{"code":"publish_review_stale","message":"Review the current draft and published version again."}}')).toBe('stale')
    expect(approvalRefusal('mutate 428: {"error":{"code":"publish_approval_required","message":"Review the full document and confirm publication."}}')).toBe('required')
    expect(approvalRefusal('mutate 412: {"error":{"code":"precondition_failed","message":"x"}}')).toBe('stale')
    expect(approvalRefusal('mutate 409: {"error":{"code":"halted","message":"A plugin said no"}}')).toBeNull()
    expect(approvalRefusal('mutate 422: {"error":{"code":"validation_failed","message":"x"}}')).toBeNull()
  })
})
