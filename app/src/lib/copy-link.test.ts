import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/structure/post;p#old'})
after(() => win.happyDOM.close())
const g = globalThis as Record<string, unknown>
for (const k of Object.getOwnPropertyNames(win)) {
  if (!(k in g)) g[k] = (win as unknown as Record<string, unknown>)[k]
}
Object.defineProperty(globalThis, 'navigator', {configurable: true, value: win.navigator})
Object.assign(g, {
  window: win, document: win.document, location: win.location, IS_REACT_ACT_ENVIRONMENT: true, BroadcastChannel: undefined,
  fetch: async () => { throw new Error('no network in this test') },
})
const {ThreadCard} = await import('../components/Comments.tsx')
const {ToastHost} = await import('../components/Toasts.tsx')
const {createRoot} = await import('react-dom/client')

test('Copy link to comment reports a missing or failing clipboard and still works on retry', async (t) => {
  const client = new QueryClient({defaultOptions: {queries: {enabled: false, gcTime: Infinity}}})
  const el = document.body.appendChild(document.createElement('div'))
  const root = createRoot(el)
  t.after(async () => {
    await act(async () => root.unmount())
    client.clear()
    el.remove()
  })
  const comment = {_id: 'c1', threadId: 'c1', documentId: 'p', documentType: 'post', fieldPath: 'title', message: 'When?', createdAt: '2026-01-01T12:00:00Z', authorEmail: null}
  const card = h(ThreadCard, {docId: 'p', docType: 'post', thread: {root: comment, replies: [], status: 'open'}})
  await act(async () => root.render(h(QueryClientProvider, {client}, card, h(ToastHost))))

  const copy = async (clipboard: unknown) => {
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: clipboard})
    await act(async () => el.querySelector<HTMLButtonElement>('[aria-label="Open comment actions menu"]')!.click())
    const button = [...el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent === 'Copy link to comment')
    assert.ok(button)
    await act(async () => button.click())
  }
  const fail = () => { throw new Error('Clipboard unavailable') }
  for (const clipboard of [undefined, {writeText: fail}, {writeText: async () => fail()}]) {
    await copy(clipboard)
    assert.equal(el.querySelector('.toast[role="alert"] strong')?.textContent, 'Unable to copy link to clipboard')
    await act(async () => el.querySelector<HTMLButtonElement>('.toast-close')!.click())
  }

  const writes: string[] = []
  await copy({writeText: async (text: string) => void writes.push(text)})
  assert.deepEqual(writes, ['http://localhost/structure/post;p#comment-c1'])
  assert.equal(el.querySelector('.toast[role="alert"]'), null)
})
