// @vitest-environment happy-dom
import {act, createElement, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {LocaleProvider} from '../src/lib/i18n'
import type {PublishReview} from '../src/lib/publish-review'
import {useReviewShortcut} from '../src/lib/review-shortcut'

// I6014 review finding (R2): Ctrl+Alt+P pressed inside an open Schedule or Publish now review
// bubbles to the document pane; it must leave that review as it is, never swap in an ordinary
// Publish. The pane's wiring (DocumentPane.tsx: docShortcut counts presses, DocFooter opens the
// review through useReviewShortcut) is mirrored here with the real dialog. No browser.
vi.mock('../src/server/barkpark', () => ({workspaceLocale: vi.fn()}))
vi.mock('../src/lib/edits', () => ({reasonOf: (msg: string) => /"message":"([^"]*)"/.exec(msg)?.[1]}))
const {PublishReviewDialog} = await import('../src/components/PublishReviewDialog')

const review: PublishReview = {
  id: 'havlys', type: 'event', draftRevision: 'd2', draftHash: 'h', publishedRevision: 'p1', diffDigest: 'x',
  before: {title: 'Havlys', content: {room: 'Sal C'}}, result: {title: 'Havlys', content: {room: 'Sal D'}}, review: 'signed',
}
type Reviewing = {kind: 'publish'} | {kind: 'schedule'} | {kind: 'publishNow'} | null
const opened: string[] = []

function Pane({start}: {start: Reviewing}) {
  const [askPublish, setAskPublish] = useState(0)
  const [reviewing, setReviewing] = useState<Reviewing>(start)
  useReviewShortcut(askPublish, reviewing !== null, true, () => (opened.push('publish'), setReviewing({kind: 'publish'})))
  return createElement(
    'div',
    {className: 'pane doc', onKeyDown: (e: React.KeyboardEvent) => e.ctrlKey && e.altKey && e.code === 'KeyP' && (e.preventDefault(), setAskPublish((n) => n + 1))},
    createElement('p', {'data-testid': 'kind'}, reviewing?.kind ?? 'none'),
    createElement('button', {'data-testid': 'form'}, 'field'),
    reviewing &&
      createElement(PublishReviewDialog, {
        title: 'Havlys',
        ...(reviewing.kind === 'schedule' ? {heading: 'Review and schedule “Havlys”', action: 'Schedule this version'} : reviewing.kind === 'publishNow' ? {heading: 'Publish draft now'} : {}),
        canPublish: true,
        prepare: async () => review,
        refresh: async () => review,
        confirm: vi.fn(async () => {}),
        onClose: () => setReviewing(null),
      }),
  )
}

let node: HTMLDivElement
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  opened.length = 0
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
async function render(start: Reviewing) {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, enabled: false}}})
  await act(async () => root.render(createElement(QueryClientProvider, {client: qc, children: createElement(LocaleProvider, {data: {locale: 'en'}, children: createElement(Pane, {start})})})))
  await settle()
}
async function press(from: Element) {
  await act(async () => void from.dispatchEvent(new KeyboardEvent('keydown', {bubbles: true, cancelable: true, ctrlKey: true, altKey: true, code: 'KeyP', key: 'p'})))
  await settle()
}
const kind = () => node.querySelector('[data-testid="kind"]')!.textContent
const confirmButton = () => node.querySelector('[data-testid="publish-review-confirm"]')!

describe('Ctrl+Alt+P over an open publish review', () => {
  it('from the form, with no review open, opens the ordinary Publish review', async () => {
    await render(null)
    await press(node.querySelector('[data-testid="form"]')!)
    expect(opened).toEqual(['publish'])
    expect(kind()).toBe('publish')
  })

  for (const start of [{kind: 'schedule'}, {kind: 'publishNow'}] as const) {
    it(`inside the ${start.kind} review, leaves that review as it is`, async () => {
      await render(start)
      const before = node.textContent
      expect(confirmButton()).toBeTruthy()
      await press(confirmButton())
      expect(opened).toEqual([])
      expect(kind()).toBe(start.kind)
      expect(node.textContent).toBe(before)
    })
  }
})
