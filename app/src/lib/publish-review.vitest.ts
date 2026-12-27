import {describe, expect, it} from 'vitest'
import {approvalRefusal, approvedPublish, asPublishReview, REVIEW_UNSUPPORTED, REVIEW_UNSUPPORTED_MESSAGE, reviewRequestFailure, confirmedApproval, reviewChanges, reviewFromServer, reviewRows, showSlot, TITLE_PATH, type PublishReview} from './publish-review'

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
    expect([showSlot(blank.before), showSlot(blank.after)]).toEqual(['(empty text)', '(no value)'])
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
    const want = {id: 'havlys', type: 'event'}
    expect(() => asPublishReview({...review(), review: ''}, want)).toThrow(/publish-review 502/)
    expect(() => asPublishReview({...review(), result: null}, want)).toThrow(/publish_review_unreadable/)
    expect(asPublishReview(review(), want).review).toBe('signed')
  })

  it('a malformed review never reaches confirmation: every field Barkpark signs is required, in its shape', () => {
    const want = {id: 'havlys', type: 'event', dataset: 'production'}
    const bad: [string, unknown][] = [
      ['null', null],
      ['an array', [review()]],
      ['a string', JSON.stringify(review())],
      ['a class instance', Object.assign(new (class Answer {})(), review())],
      ['no review', {...review(), review: undefined}],
      ['a review that is no string', {...review(), review: {token: 'signed'}}],
      ['no draftRevision', {...review(), draftRevision: undefined}],
      ['a null draftRevision', {...review(), draftRevision: null}],
      ['an empty draftRevision', {...review(), draftRevision: ''}],
      ['no draftHash', {...review(), draftHash: undefined}],
      ['an empty draftHash', {...review(), draftHash: ''}],
      ['no diffDigest', {...review(), diffDigest: undefined}],
      ['a numeric diffDigest', {...review(), diffDigest: 7}],
      ['no publishedRevision', {...review(), publishedRevision: undefined}],
      ['an empty publishedRevision', {...review(), publishedRevision: ''}],
      ['a before without its publishedRevision', {...review(), publishedRevision: null}],
      ['a publishedRevision without its before', {...review(), before: null}],
      ['no before key', (({before: _, ...r}) => r)(review())],
      ['a result that is an array', {...review(), result: []}],
      ['a result without content', {...review(), result: {title: 'Havlys'}}],
      ['a result whose content is an array', {...review(), result: {title: 'Havlys', content: []}}],
      ['a result whose content is null', {...review(), result: {title: 'Havlys', content: null}}],
      ['a before whose content is a string', {...review(), before: {title: 'Havlys', content: 'Sal C'}}],
      ['a numeric title', {...review(), result: {title: 7, content: {}}}],
      ['a publicId that is no string', {...review(), publicId: 7}],
    ]
    for (const [what, body] of bad) expect(() => asPublishReview(body, want), what).toThrow(/publish-review 502: .*"code":"publish_review_unreadable"/)
  })

  it('a review of another document, type or dataset than the one asked for is no review of it', () => {
    const want = {id: 'havlys', type: 'event', dataset: 'production'}
    for (const body of [{...review(), id: 'drafts.havlys'}, {...review(), id: 'other'}, {...review(), type: 'post'}, {...review(), dataset: 'staging'}]) {
      expect(() => asPublishReview(body, want)).toThrow(/publish-review 502: .*"code":"publish_review_mismatch"/)
    }
    // The same document, as Barkpark answers it: no dataset key, or the one asked for.
    expect(asPublishReview(review(), want).id).toBe('havlys')
    expect(asPublishReview({...review(), dataset: 'production'}, want).id).toBe('havlys')
    expect(asPublishReview({...review(), publicId: 'havlys'}, want).id).toBe('havlys')
    // A first publication: no published version and no published revision.
    expect(asPublishReview(review({before: null, publishedRevision: null}), want).before).toBeNull()
  })

  it('a malformed or mismatched review is no approval refusal: it is said, never re-reviewed and retried', () => {
    expect(approvalRefusal('publish-review 502: {"error":{"code":"publish_review_unreadable","message":"x"}}')).toBeNull()
    expect(approvalRefusal('publish-review 502: {"error":{"code":"publish_review_mismatch","message":"x"}}')).toBeNull()
  })

  it('reads Barkpark’s approval refusals: 409 stale, 428 required, 412 precondition; other refusals are not', () => {
    expect(approvalRefusal('mutate 409: {"error":{"code":"publish_review_stale","message":"Review the current draft and published version again."}}')).toBe('stale')
    expect(approvalRefusal('mutate 428: {"error":{"code":"publish_approval_required","message":"Review the full document and confirm publication."}}')).toBe('required')
    expect(approvalRefusal('mutate 412: {"error":{"code":"precondition_failed","message":"x"}}')).toBe('stale')
    expect(approvalRefusal('mutate 409: {"error":{"code":"halted","message":"A plugin said no"}}')).toBeNull()
    expect(approvalRefusal('mutate 422: {"error":{"code":"validation_failed","message":"x"}}')).toBeNull()
    // A schedule's refusals read the same way (lib/schedules.ts); its own conflict (one already set) is not one.
    expect(approvalRefusal('schedule 409: {"error":{"code":"publish_review_stale","message":"x"}}')).toBe('stale')
    expect(approvalRefusal('schedule 428: {"error":{"code":"publish_approval_required","message":"x"}}')).toBe('required')
    expect(approvalRefusal('schedule 409: {"error":{"code":"conflict","message":"this document already has a pending scheduled publish"}}')).toBeNull()
  })
})

describe('publish review: an explicit dataset, held on both sides', () => {
  it('a review the server accepted for a non-default dataset is accepted again in the browser', () => {
    const scoped = {...review(), dataset: 'staging-eu'}
    // The server's own check, as edits.ts requestPublishReview runs it…
    const onServer = asPublishReview(scoped, {id: 'havlys', type: 'event', dataset: 'staging-eu'})
    // …and the browser's, with the dataset the server sent along.
    expect(reviewFromServer({review: onServer, dataset: 'staging-eu'}, {id: 'havlys', type: 'event'}).review).toBe('signed')
  })

  it('a review of another dataset, or an answer without one, is still no review', () => {
    expect(() => reviewFromServer({review: {...review(), dataset: 'production'}, dataset: 'staging-eu'}, {id: 'havlys', type: 'event'})).toThrow(/publish_review_mismatch/)
    expect(() => reviewFromServer({review: review()}, {id: 'havlys', type: 'event'})).toThrow(/publish_review_unreadable/)
    expect(() => reviewFromServer(review(), {id: 'havlys', type: 'event'})).toThrow(/publish_review_unreadable/)
  })
})

describe('publish review: a schedule’s approval at run time', () => {
  it('passes on only a signed review with confirm === true', () => {
    expect(confirmedApproval({publishApproval: {review: 'signed', confirm: true}})).toEqual({review: 'signed', confirm: true})
  })

  it('refuses a missing or false confirmation, or no signed review, as a 428', () => {
    for (const publishApproval of [{review: 'signed'}, {review: 'signed', confirm: false}, {review: 'signed', confirm: 'true'}, {review: '', confirm: true}, {confirm: true}, null, undefined]) {
      expect(() => confirmedApproval({id: 'havlys', type: 'event', publishAt: '2030-06-10T12:00:00Z', publishApproval})).toThrow(/schedule 428: .*publish_approval_required/)
    }
    expect(() => confirmedApproval(null)).toThrow(/publish_approval_required/)
  })
})

describe('publish review: an older Barkpark without the route (404)', () => {
  it('reads every 404 as "this Barkpark cannot review", never as a missing document, and never as a stale review to retry', () => {
    for (const body of [{error: {code: 'not_found', message: 'document not found', hint: 'x'}}, {}, '<html>404</html>', null]) {
      const e = reviewRequestFailure(404, body)
      expect(e.message).toBe(`publish-review 404: {"error":{"code":"${REVIEW_UNSUPPORTED}","message":"${REVIEW_UNSUPPORTED_MESSAGE}"}}`)
      expect(e.message).not.toMatch(/document not found/)
      expect(approvalRefusal(e.message)).toBeNull()
    }
    expect(REVIEW_UNSUPPORTED_MESSAGE).toMatch(/nothing was published/)
    expect(REVIEW_UNSUPPORTED_MESSAGE).toMatch(/needs an update/)
  })

  it('any other refusal keeps Barkpark\'s code and message, without its hint', () => {
    expect(reviewRequestFailure(403, {error: {code: 'forbidden', message: 'No access.', hint: 'Ask an admin.'}}).message).toBe('publish-review 403: {"error":{"code":"forbidden","message":"No access."}}')
    expect(reviewRequestFailure(500, {oops: 1}).message).toBe('publish-review 500: {"oops":1}')
  })
})
