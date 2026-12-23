// @vitest-environment happy-dom
import {act, createElement} from 'react'
import {createRoot} from 'react-dom/client'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {COMMENT_TYPE, threadsOf} from '../src/lib/comment-threads'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {LocaleProvider} from '../src/lib/i18n'
import {canPublishNow} from '../src/lib/publish-phase'
import {approvedPublish, REVIEW_UNSUPPORTED_MESSAGE, reviewRequestFailure, type PublishReview} from '../src/lib/publish-review'

// I6014 (Option B): Publish's review dialog, no browser. Barkpark is the mocked prepare / refresh /
// confirm the footer passes in (components/DocumentPane.tsx), and confirm records what it would send.
vi.mock('../src/server/barkpark', () => ({workspaceLocale: vi.fn()}))
vi.mock('../src/lib/edits', () => ({
  reviewPublish: vi.fn(),
  publishReviewed: vi.fn(),
  reasonOf: (msg: string) => /"message":"([^"]*)"/.exec(msg)?.[1],
}))
vi.mock('../src/lib/session', () => ({meQuery: {queryKey: ['me'], enabled: false}, useCanWrite: () => ({canPublish: true})}))
vi.mock('../src/lib/people', () => ({peopleNamesQuery: {queryKey: ['names'], queryFn: async () => ({})}}))
vi.mock('../src/lib/comments', async () => import('../src/lib/comment-threads'))
vi.mock('../src/components/HistoryPanel', () => ({ago: () => 'now'}))
vi.mock('../src/components/Presence', () => ({}))
const {PublishReviewDialog, BulkPublishReviewDialog} = await import('../src/components/PublishReviewDialog')

const published = {title: 'Havlys', content: {title: 'Havlys', room: 'Sal C', note: 'Doors 19:00', poster: 'removed by a colleague'}}
const review = (room: string, token: string, rev = 'd2'): PublishReview => ({
  id: 'havlys', type: 'event', draftRevision: rev, draftHash: 'h', publishedRevision: 'p1', diffDigest: 'x',
  before: published,
  result: {title: 'Havlys', content: {title: 'Havlys', room, note: 'Doors 19:00'}},
  review: token,
})
const stale = new Error('mutate 409: {"error":{"code":"publish_review_stale","message":"Review the current draft and published version again."}}')
const required = new Error('mutate 428: {"error":{"code":"publish_approval_required","message":"Review the full document and confirm publication."}}')

let node: HTMLDivElement
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
})
afterEach(() => {
  act(() => root.unmount())
  node.remove()
  vi.unstubAllGlobals()
})
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 5))))
async function render(el: ReturnType<typeof createElement>) {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, enabled: false}}})
  qc.setQueryData(['schemas'], []) // the studio has its content model before a review opens
  await act(async () => root.render(createElement(QueryClientProvider, {client: qc, children: createElement(LocaleProvider, {data: {locale: 'en'}, children: el})})))
  await settle()
}
const confirmButton = () => node.querySelector<HTMLButtonElement>('[data-testid="publish-review-confirm"]')!
const text = () => node.textContent ?? ''
const change = (path: string) => node.querySelector(`.publish-review-changes li[data-path="${path}"]`)

function dialog(over: {prepare?: () => Promise<PublishReview | null>; canPublish?: boolean} = {}) {
  const sent: unknown[] = []
  const props = {
    title: 'Havlys',
    prepare: vi.fn(over.prepare ?? (async () => review('Sal D', 'signed-1'))),
    refresh: vi.fn(async () => review('Sal E', 'signed-2', 'd3')),
    confirm: vi.fn(async (r: PublishReview) => void sent.push(approvedPublish(r))),
    canPublish: over.canPublish ?? true,
    onClose: vi.fn(),
  }
  return {props, sent}
}

describe('Publish review dialog', () => {
  it('shows the full diff before anything is published: the pre-existing title, "Sal C" → "Sal D", and a colleague’s deletion', async () => {
    const {props, sent} = dialog()
    await render(createElement(PublishReviewDialog, props))
    expect(props.prepare).toHaveBeenCalledTimes(1)
    expect(props.confirm).not.toHaveBeenCalled()
    expect(sent).toEqual([])
    expect(change('room')?.textContent).toContain('Sal C')
    expect(change('room')?.textContent).toContain('Sal D')
    expect(change('poster')?.getAttribute('data-change')).toBe('removed')
    expect(change('poster')?.textContent).toContain('removed by a colleague')
    // The whole public result, unchanged fields and the title included.
    const result = node.querySelector('.publish-review-result')!
    expect(result.querySelector('[data-path="@title"]')?.textContent).toContain('Havlys')
    expect(result.querySelector('[data-path="note"]')?.textContent).toContain('Doors 19:00')
    expect(text()).toContain('2 changes since the last publish. They may have been made by someone other than you.')
    expect(confirmButton().disabled).toBe(false)
  })

  it('a first publication shows the whole document', async () => {
    const {props} = dialog({prepare: vi.fn(async () => ({...review('Sal C', 'signed-new'), before: null, publishedRevision: null}))})
    await render(createElement(PublishReviewDialog, props))
    expect(text()).toContain('First publication: the whole document below becomes public.')
    expect(node.querySelector('.publish-review-changes')).toBeNull()
    expect(node.querySelector('.publish-review-result [data-path="room"]')?.textContent).toContain('Sal C')
  })

  it('only the explicit confirmation sends the publish, with that displayed review’s signed approval', async () => {
    const {props, sent} = dialog()
    await render(createElement(PublishReviewDialog, props))
    await act(async () => confirmButton().click())
    await settle()
    expect(props.confirm).toHaveBeenCalledTimes(1)
    expect(sent).toEqual([{publish: {id: 'havlys', type: 'event', publishApproval: {review: 'signed-1', confirm: true}}}])
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('an older Barkpark without publish review (404) fails closed: its clear reason, no review, no confirmation, nothing sent', async () => {
    const older = reviewRequestFailure(404, {error: {code: 'not_found', message: 'document not found'}})
    const {props, sent} = dialog({prepare: vi.fn(async () => Promise.reject(older))})
    await render(createElement(PublishReviewDialog, props))
    expect(text()).toContain(REVIEW_UNSUPPORTED_MESSAGE)
    expect(text()).not.toContain('document not found')
    expect(node.querySelector('.publish-review-changes')).toBeNull()
    expect(confirmButton().disabled).toBe(true)
    await act(async () => confirmButton().click())
    await settle()
    expect(props.confirm).not.toHaveBeenCalled()
    expect(props.refresh).not.toHaveBeenCalled()
    expect(sent).toEqual([])
    expect(props.onClose).not.toHaveBeenCalled() // stays open with the reason until the editor closes it
  })

  it('Cancel sends nothing', async () => {
    const {props, sent} = dialog()
    await render(createElement(PublishReviewDialog, props))
    await act(async () => [...node.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click())
    expect(sent).toEqual([])
    expect(props.confirm).not.toHaveBeenCalled()
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('a colleague’s edit mid-dialog (409): no silent retry or rebase, the draft is kept, the banner shows, the diff is refreshed and a new confirmation is needed', async () => {
    const {props, sent} = dialog()
    props.confirm.mockImplementationOnce(async (r: PublishReview) => {
      sent.push(approvedPublish(r))
      throw stale
    })
    await render(createElement(PublishReviewDialog, props))
    await act(async () => confirmButton().click())
    await settle()
    // Sent once with the first review, never again on its own.
    expect(props.confirm).toHaveBeenCalledTimes(1)
    expect(sent).toEqual([{publish: {id: 'havlys', type: 'event', publishApproval: {review: 'signed-1', confirm: true}}}])
    expect(props.onClose).not.toHaveBeenCalled()
    expect(node.querySelector('[data-testid="publish-review-stale"]')?.textContent).toContain('Your draft is kept')
    // The fresh review is shown: Sal C → Sal E now.
    expect(props.refresh).toHaveBeenCalledTimes(1)
    expect(change('room')?.textContent).toContain('Sal E')
    expect(change('room')?.textContent).not.toContain('Sal D')
    expect(props.confirm).toHaveBeenCalledTimes(1)
    // The new confirmation sends the new review, and only that one.
    await act(async () => confirmButton().click())
    await settle()
    expect(props.confirm).toHaveBeenCalledTimes(2)
    expect(sent.at(-1)).toEqual({publish: {id: 'havlys', type: 'event', publishApproval: {review: 'signed-2', confirm: true}}})
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('a missing approval (428) is handled as stale: banner, fresh review, no retry', async () => {
    const {props} = dialog()
    props.confirm.mockRejectedValueOnce(required)
    await render(createElement(PublishReviewDialog, props))
    await act(async () => confirmButton().click())
    await settle()
    expect(props.confirm).toHaveBeenCalledTimes(1)
    expect(props.refresh).toHaveBeenCalledTimes(1)
    expect(node.querySelector('[data-testid="publish-review-stale"]')?.textContent).toContain('needs a confirmation of the current version')
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('another refusal is said, not retried, and asks no new review', async () => {
    const {props} = dialog()
    props.confirm.mockRejectedValueOnce(new Error('mutate 422: {"error":{"code":"validation_failed","message":"Title is required"}}'))
    await render(createElement(PublishReviewDialog, props))
    await act(async () => confirmButton().click())
    await settle()
    expect(props.refresh).not.toHaveBeenCalled()
    expect(text()).toContain('Could not publish: Title is required')
  })

  it('a seat that may not publish (a contributor) cannot confirm, and the footer’s Publish stays disabled', async () => {
    const {props, sent} = dialog({canPublish: false})
    await render(createElement(PublishReviewDialog, props))
    expect(confirmButton().disabled).toBe(true)
    await act(async () => confirmButton().click())
    expect(sent).toEqual([])
    expect(canPublishNow({canPublish: false, phase: 'idle', paused: false})).toBe(false)
    expect(canPublishNow({canPublish: true, phase: 'idle', paused: false})).toBe(true)
  })

  it('nothing to publish closes without asking for a confirmation', async () => {
    const {props} = dialog({prepare: vi.fn(async () => null)})
    await render(createElement(PublishReviewDialog, props))
    expect(props.onClose).toHaveBeenCalledTimes(1)
    expect(props.confirm).not.toHaveBeenCalled()
  })
})

it('the comment menu shows the viewer’s change and only publishes the displayed review on confirmation', async () => {
  const {ThreadCard} = await import('../src/components/Comments')
  const {reviewPublish, publishReviewed} = await import('../src/lib/edits')
  const qc = new QueryClient()
  qc.setQueryData(['schemas'], [])
  const thread = threadsOf([{
    _id: 'c1', _draft: true, threadId: 'c1', documentId: 'post', documentType: 'post', fieldPath: 'body',
    authorEmail: 'viewer@example.org', message: 'Viewer edit', createdAt: '2026-12-18T12:00:00Z', state: 'resolved',
  }])[0]!
  const shown = {...review('Sal D', 'comment-review'), id: 'c1', type: COMMENT_TYPE,
    before: {content: {message: 'Original'}}, result: {content: {message: 'Viewer edit'}}}
  vi.mocked(reviewPublish).mockResolvedValue(shown)
  node.className = 'pane doc'
  await render(createElement(QueryClientProvider, {client: qc}, createElement(ThreadCard, {thread, docId: 'post', docType: 'post'})))
  await act(async () => node.querySelector<HTMLButtonElement>('[aria-label="Open comment actions menu"]')!.click())
  await act(async () => [...node.querySelectorAll('button')].find((b) => b.textContent === 'Review and publish comment')!.click())
  await settle()
  expect(reviewPublish).toHaveBeenCalledWith({_publishedId: 'c1', _type: COMMENT_TYPE})
  expect(change('message')?.textContent).toMatch(/Original[\s\S]*Viewer edit/)
  expect(publishReviewed).not.toHaveBeenCalled()
  await act(async () => confirmButton().click())
  expect(publishReviewed).toHaveBeenCalledExactlyOnceWith(qc, shown)
})

describe('Bulk publish review dialog', () => {
  it('shows every reviewed draft’s changes and answers only on an explicit click', async () => {
    const onAnswer = vi.fn()
    const reviews = [{name: 'Havlys', review: review('Sal D', 's1')}, {name: 'Ny', review: {...review('Sal A', 's2'), id: 'ny', before: null}}]
    await render(createElement(BulkPublishReviewDialog, {reviews, canPublish: true, onAnswer}))
    expect(onAnswer).not.toHaveBeenCalled()
    const havlys = node.querySelector('[data-doc="havlys"]')!
    expect(havlys.querySelector('li[data-path="room"]')?.textContent).toMatch(/Sal C[\s\S]*Sal D/)
    expect(havlys.querySelector('li[data-path="poster"]')?.getAttribute('data-change')).toBe('removed')
    expect(node.querySelector('[data-doc="ny"]')?.textContent).toContain('First publication')
    await act(async () => node.querySelector<HTMLButtonElement>('[data-testid="bulk-publish-review-confirm"]')!.click())
    expect(onAnswer).toHaveBeenCalledWith(true)
  })

  it('a seat that may not publish cannot confirm', async () => {
    const onAnswer = vi.fn()
    await render(createElement(BulkPublishReviewDialog, {reviews: [{name: 'Havlys', review: review('Sal D', 's1')}], canPublish: false, onAnswer}))
    expect(node.querySelector<HTMLButtonElement>('[data-testid="bulk-publish-review-confirm"]')!.disabled).toBe(true)
  })
})
