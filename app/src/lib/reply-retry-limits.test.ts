// Mount the reply and the item dialog with controlled comment reads and writes.
import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'

register('./tsx.hooks.mjs', import.meta.url)
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../lib/comments' && context.parentURL?.endsWith('/components/Comments.tsx')) {
      const source = `export * from '${new URL('./comments.ts', import.meta.url)}'
        export const postComment = ({data}) => globalThis.sendComment(data)
        export const commentsQuery = id => ({queryKey: ['comments', id], queryFn: async () => globalThis.readComments()})`
      return {url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true}
    }
    return next(specifier, context)
  },
})
const win = new Window({url: 'http://localhost/'})
after(() => win.happyDOM.close())
const g = globalThis as Record<string, unknown>
for (const k of Object.getOwnPropertyNames(win)) {
  if (!(k in g)) g[k] = (win as unknown as Record<string, unknown>)[k]
}
Object.assign(g, {
  window: win, document: win.document, location: win.location, CSS: win.CSS, IS_REACT_ACT_ENVIRONMENT: true, BroadcastChannel: undefined,
  fetch: async () => { throw new Error('no network in this test') },
})
const {CommentsContext, ThreadCard} = await import('../components/Comments.tsx')
const {ObjectArrayInput} = await import('../components/ObjectArrayInput.tsx')
const {ToastHost} = await import('../components/Toasts.tsx')
const {createRoot} = await import('react-dom/client')

async function mount(t: TestContext, child: React.ReactElement) {
  const client = new QueryClient({defaultOptions: {queries: {enabled: false, gcTime: Infinity}}})
  const el = document.body.appendChild(document.createElement('div'))
  el.className = 'pane doc'
  const root = createRoot(el)
  t.after(async () => { await act(async () => root.unmount()); client.clear() })
  await act(async () => root.render(h(QueryClientProvider, {client}, child, h(ToastHost))))
}

const click = (selector: string) => act(async () => document.querySelector<HTMLElement>(selector)!.click())
const type = (input: Element, text: string) => act(async () => {
  const proto = input.tagName === 'INPUT' ? win.HTMLInputElement.prototype : win.HTMLTextAreaElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, text)
  input.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
})

test('a stalled reply check unlocks the box and its late answer cannot send', async (t) => {
  const writes: string[] = []
  const reads: ((rows: {_id: string}[]) => void)[] = []
  g.sendComment = async ({id}: {id: string}) => { writes.push(id); throw new Error('Reply lost') }
  g.readComments = () => new Promise((resolve) => reads.push(resolve))
  const root = {_id: 'a', threadId: 'a', documentId: 'p', documentType: 'post', fieldPath: 'title', message: 'When?', createdAt: '2026-01-01T12:00:00Z', authorEmail: null}
  await mount(t, h(ThreadCard, {docId: 'p', docType: 'post', thread: {root, replies: [], status: 'open'}}))
  const box = document.querySelector('textarea')!
  const send = () => click('button.send')
  const failure = () => document.querySelector('.toast[data-tone="critical"]')?.textContent ?? ''
  await type(box, 'At six')
  await send()
  assert.match(failure(), /Failed to send/)
  await click('.toast-close')
  t.mock.timers.enable({apis: ['setTimeout']})
  await send()
  assert.equal(reads.length, 1)
  assert.ok(box.disabled)
  await act(async () => { t.mock.timers.tick(10_000) })
  assert.equal(box.disabled, false, 'reply still locked after ten seconds')
  for (const selector of ['button.mention', 'button.send']) assert.equal(document.querySelector<HTMLButtonElement>(selector)!.disabled, false)
  assert.match(failure(), /Failed to send/)
  assert.equal(box.value, 'At six')
  assert.equal(writes.length, 1)

  // Retry before the stalled read completes. Only the fresh answer may clear the draft.
  await send()
  assert.equal(reads.length, 2)
  await act(async () => reads[0]!([]))
  assert.equal(writes.length, 1)
  assert.equal(box.value, 'At six')
  assert.ok(box.disabled)
  await act(async () => reads[1]!([{_id: writes[0]!}]))
  assert.equal(writes.length, 1)
  assert.equal(box.value, '')
  assert.equal(box.disabled, false)
})

test('opening a field comment focuses it, choosing another item keeps focus in tree search', async (t) => {
  t.mock.getter(win.HTMLElement.prototype, 'clientWidth', () => 1000)
  const field = {name: 'items', type: 'array', of: {type: 'composite', name: 'item', fields: [{name: 'title', type: 'string', title: 'Title'}]}}
  const value = ['A', 'B'].map((_key) => ({_key, title: _key}))
  const api = {docId: 'p', docType: 'post', threads: [], open() {}, select() {}}
  await mount(t, h(CommentsContext.Provider, {value: api}, h(ObjectArrayInput, {id: 'items', field, value, onChange() {}, openRef() { throw new Error('Unexpected reference') }})))
  await click('.array-item-preview')
  await click('.item-tree-toggle')
  await click('.item-fields .comment-add')
  const comment = () => document.querySelector<HTMLTextAreaElement>('.comment-popover textarea')!
  assert.ok(document.activeElement === comment())
  await type(comment(), 'Review A')
  const search = document.querySelector<HTMLInputElement>('.item-tree-search input')!
  await act(async () => search.focus())
  await type(search, 'B')
  await act(async () => void search.dispatchEvent(new win.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}) as unknown as Event))
  assert.equal(document.querySelector('.crumb.current')?.textContent, '#2 B')
  assert.ok(document.activeElement === search, 'choosing B took focus from search')
  await type(document.activeElement!, 'Birch')
  assert.equal(search.value, 'Birch')
  assert.equal(comment().value, '')
})
