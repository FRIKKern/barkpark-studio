// @vitest-environment happy-dom
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {act, createElement, type ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {LocaleProvider} from '../src/lib/i18n'
import type {PublishReview} from '../src/lib/publish-review'

// I6014 review findings 1 and 4: Schedule publish and Publish now go through the publish review
// and send only its confirmed approval; an existing schedule is never dropped before Barkpark
// has taken that publish, and stays as it was on a refusal; the Releases tool's Publish now is
// closed to a seat that may not publish. No browser: Barkpark is mocked at lib/edits.ts and
// lib/schedules.ts, and every call is recorded in order.
const {calls, edits, schedules, seat} = vi.hoisted(() => {
  const calls: string[] = []
  return {
    calls,
    edits: {publishReviewed: vi.fn(), reasonOf: (msg: string) => /"message":"([^"]*)"/.exec(msg)?.[1]},
    schedules: {cancelSchedule: vi.fn(), schedulePublish: vi.fn(), pauseSchedule: vi.fn(), resumeSchedule: vi.fn(), fetchMoreSchedules: vi.fn(), schedulesQuery: {queryKey: ['schedules'], queryFn: vi.fn()}},
    seat: {canPublish: true, publishReason: undefined as string | undefined},
  }
})
vi.mock('../src/server/barkpark', () => ({workspaceLocale: vi.fn()}))
vi.mock('../src/lib/edits', () => edits)
vi.mock('../src/lib/schedules', () => schedules)
vi.mock('../src/components/Toasts', () => ({toast: vi.fn()}))
vi.mock('../src/lib/session', () => ({useCanWrite: () => ({canWrite: true, ...seat})}))
vi.mock('../src/lib/person-source', () => ({useCurrentUser: () => ({id: 'u1'})}))
vi.mock('../src/lib/bulk-publish', () => ({checkedReview: vi.fn()}))
vi.mock('../src/lib/publish-judge', () => ({documentJudge: () => ({})}))
vi.mock('../src/components/Preview', () => ({DocPreview: ({doc}: {doc: {title?: string}}) => createElement('span', null, doc.title)}))
vi.mock('../src/components/ReleasesCalendar', () => ({ReleasesCalendar: () => null, ZonePicker: () => null}))
vi.mock('../src/lib/now', () => ({useZone: () => 'UTC'}))
vi.mock('../src/lib/data', () => ({
  docQuery: (_type: string, id: string) => ({queryKey: ['doc', id], queryFn: async () => doc}),
  ensureDocs: async () => {},
  previewTitle: (d: {title?: string}) => d.title ?? '',
  schemaOf: () => undefined,
  schemasQuery: {queryKey: ['schemas']},
}))
const {publishScheduledNow, scheduleReviewed} = await import('../src/lib/schedule-actions')
const {PublishReviewDialog} = await import('../src/components/PublishReviewDialog')
const {checkedReview} = await import('../src/lib/bulk-publish')
const {Releases} = await import('../src/components/Releases')

const doc = {_id: 'drafts.havlys', _publishedId: 'havlys', _type: 'event', _rev: 'd2', _draft: true, _hasPublished: true, title: 'Havlys'}
const schedule = {_id: 'sch-1', documentId: 'havlys', type: 'event', publishAt: '2030-06-10T12:00:00Z', status: 'scheduled'}
const review = (token: string, rev = 'd2'): PublishReview => ({
  id: 'havlys', type: 'event', draftRevision: rev, draftHash: 'h', publishedRevision: 'p1', diffDigest: 'x',
  before: {title: 'Havlys', content: {room: 'Sal C'}}, result: {title: 'Havlys', content: {room: 'Sal D'}}, review: token,
})
const stale = new Error('mutate 409: {"error":{"code":"publish_review_stale","message":"Review the current draft and published version again."}}')
const required = new Error('schedule 428: {"error":{"code":"publish_approval_required","message":"Review the full document and confirm publication."}}')

let node: HTMLDivElement
let root: ReturnType<typeof createRoot>
let qc: QueryClient
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  calls.length = 0
  seat.canPublish = true
  seat.publishReason = undefined
  edits.publishReviewed.mockReset().mockImplementation(async (_qc: unknown, r: PublishReview) => void calls.push(`publish ${r.review}`))
  schedules.cancelSchedule.mockReset().mockImplementation(async ({data}: {data: {scheduleId: string}}) => (calls.push(`cancel ${data.scheduleId}`), {ok: true}))
  schedules.schedulePublish.mockReset().mockImplementation(async ({data}: {data: {publishApproval: {review: string}}}) => (calls.push(`schedule ${data.publishApproval.review}`), {}))
  schedules.resumeSchedule.mockReset()
  qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
  vi.spyOn(qc, 'invalidateQueries').mockResolvedValue()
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
async function render(el: ReactNode) {
  await act(async () => root.render(createElement(QueryClientProvider, {client: qc}, createElement(LocaleProvider, {data: {locale: 'en'}, children: el}))))
  await settle()
}
const button = (name: string) => [...node.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)

describe('Schedule publish and Publish now send only a confirmed review', () => {
  it('Schedule publish sends the confirmed review’s signed approval with the time, and touches no schedule', async () => {
    await scheduleReviewed(qc, doc as never, review('signed-1'), '2030-06-10T12:00:00Z')
    expect(schedules.schedulePublish).toHaveBeenCalledWith({data: {id: 'havlys', type: 'event', publishAt: '2030-06-10T12:00:00Z', publishApproval: {review: 'signed-1', confirm: true}}})
    expect(calls).toEqual(['schedule signed-1'])
  })

  it('Publish now publishes the confirmed review first, then drops the schedule', async () => {
    await publishScheduledNow(qc, doc as never, schedule as never, review('signed-1'))
    expect(calls).toEqual(['publish signed-1', 'cancel sch-1'])
  })

  it('a refused Publish now (409) leaves the schedule as it was: never cancelled, never re-created', async () => {
    edits.publishReviewed.mockRejectedValueOnce(stale)
    await expect(publishScheduledNow(qc, doc as never, schedule as never, review('signed-1'))).rejects.toBe(stale)
    expect(schedules.cancelSchedule).not.toHaveBeenCalled()
    expect(schedules.schedulePublish).not.toHaveBeenCalled()
    expect(calls).toEqual([])
  })

  it('Publish now through the review: Cancel sends nothing and keeps the schedule; a 409 shows a fresh review and keeps the schedule until the new confirmation is taken', async () => {
    const prepare = vi.fn(async () => review('signed-1'))
    const refresh = vi.fn(async () => review('signed-2', 'd3'))
    const confirm = (r: PublishReview) => publishScheduledNow(qc, doc as never, schedule as never, r)
    const onClose = vi.fn()
    await render(createElement(PublishReviewDialog, {title: 'Havlys', heading: 'Publish draft now', canPublish: true, prepare, refresh, confirm, onClose}))
    await act(async () => button('Cancel')!.click())
    expect(calls).toEqual([])
    expect(onClose).toHaveBeenCalledTimes(1)

    await act(async () => root.unmount())
    root = createRoot(node)
    onClose.mockReset()
    edits.publishReviewed.mockRejectedValueOnce(stale)
    await render(createElement(PublishReviewDialog, {title: 'Havlys', heading: 'Publish draft now', canPublish: true, prepare, refresh, confirm, onClose}))
    expect(node.textContent).toContain('Publish draft now')
    await act(async () => button('Publish this version')!.click())
    await settle()
    expect(schedules.cancelSchedule).not.toHaveBeenCalled() // refused: the schedule stays
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(node.querySelector('[data-testid="publish-review-stale"]')).not.toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => button('Publish this version')!.click())
    await settle()
    expect(calls).toEqual(['publish signed-2', 'cancel sch-1'])
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Schedule publish through the review: a missing approval (428) is never retried; the fresh review’s confirmation schedules', async () => {
    schedules.schedulePublish.mockRejectedValueOnce(required)
    const refresh = vi.fn(async () => review('signed-2', 'd3'))
    const confirm = (r: PublishReview) => scheduleReviewed(qc, doc as never, r, '2030-06-10T12:00:00Z')
    await render(createElement(PublishReviewDialog, {title: 'Havlys', heading: 'Review and schedule “Havlys”', action: 'Schedule this version', canPublish: true, prepare: async () => review('signed-1'), refresh, confirm, onClose: vi.fn()}))
    await act(async () => button('Schedule this version')!.click())
    await settle()
    expect(schedules.schedulePublish).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(node.querySelector('[data-testid="publish-review-stale"]')?.textContent).toContain('needs a confirmation of the current version')
    await act(async () => button('Schedule this version')!.click())
    await settle()
    expect(calls).toEqual(['schedule signed-2'])
    expect(edits.publishReviewed).not.toHaveBeenCalled()
  })

  it('a fresh review that finds nothing left to publish closes the dialog, sending nothing', async () => {
    edits.publishReviewed.mockRejectedValueOnce(stale)
    const onClose = vi.fn()
    await render(createElement(PublishReviewDialog, {title: 'Havlys', canPublish: true, prepare: async () => review('signed-1'), refresh: async () => null, confirm: (r: PublishReview) => publishScheduledNow(qc, doc as never, schedule as never, r), onClose}))
    await act(async () => button('Publish this version')!.click())
    await settle()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(schedules.cancelSchedule).not.toHaveBeenCalled()
  })
})

describe('the Releases tool’s Publish now', () => {
  async function releases() {
    schedules.schedulesQuery.queryFn.mockResolvedValue({supported: true, schedules: [schedule], more: null})
    qc.setQueryData(['schedules'], {supported: true, schedules: [schedule], more: null})
    qc.setQueryData(['doc', 'havlys'], doc)
    vi.mocked(checkedReview).mockResolvedValue(review('signed-1'))
    await render(createElement(Releases))
    await settle()
    await act(async () => node.querySelector<HTMLButtonElement>('[aria-label="Scheduled draft actions"]')!.click())
  }

  it('is closed to a seat that may not publish (a contributor): disabled, with its reason, and nothing is reviewed or sent', async () => {
    seat.canPublish = false
    seat.publishReason = 'Your role Contributor does not have permission to publish this document.'
    await releases()
    const item = [...node.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent?.includes('Publish now'))!
    expect(item.disabled).toBe(true)
    expect(item.title).toBe(seat.publishReason)
    await act(async () => item.click())
    await settle()
    expect(node.querySelector('[data-testid="publish-review"]')).toBeNull()
    expect(checkedReview).not.toHaveBeenCalled()
    expect(calls).toEqual([])
  })

  it('for a seat that may publish, opens the review and publishes only its confirmation, then drops the schedule', async () => {
    vi.mocked(checkedReview).mockClear()
    await releases()
    const item = [...node.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent?.includes('Publish now'))!
    expect(item.disabled).toBe(false)
    await act(async () => item.click())
    await settle()
    expect(node.querySelector('[data-testid="publish-review"]')).not.toBeNull()
    expect(checkedReview).toHaveBeenCalledTimes(1)
    expect(calls).toEqual([])
    await act(async () => button('Publish this version')!.click())
    await settle()
    expect(calls).toEqual(['publish signed-1', 'cancel sch-1'])
  })
})
