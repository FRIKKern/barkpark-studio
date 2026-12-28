// Escape in a comment with words in it asks before throwing them away. The composer is drawn on the
// page itself, outside the document pane, by a field's comment button (Comments.tsx FieldComments)
// and by a selection in the text (InlineComments.tsx CommentOffer), so its question has no pane
// around it to be drawn over. Mounted in happy-dom (as held-press-mount.test.ts).
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Window} from 'happy-dom'
import {act, createElement as h, type ReactNode} from 'react'

register('./tsx.hooks.mjs', import.meta.url)
globalThis.fetch = async () => {
  throw new Error('no network in this test')
}
const win = new Window({url: 'http://localhost/structure/post;p1'})
const g = globalThis as Record<string, unknown>
for (const k of Object.getOwnPropertyNames(win)) {
  if (k in globalThis) continue
  try {
    g[k] = (win as unknown as Record<string, unknown>)[k]
  } catch {}
}
for (const k of ['window', 'document', 'location', 'getSelection', 'requestAnimationFrame', 'cancelAnimationFrame']) Object.defineProperty(globalThis, k, {configurable: true, writable: true, value: k === 'window' ? win : (win as unknown as Record<string, unknown>)[k]})
g.IS_REACT_ACT_ENVIRONMENT = true
after(() => win.happyDOM.close())

const {CommentsContext, FieldComments} = await import('../components/Comments.tsx')
const {CommentOffer} = await import('../components/InlineComments.tsx')
const {meQuery} = await import('./session.ts')
const {meOf} = await import('./me-of.ts')
const {createRoot} = await import('react-dom/client')
const {createPortal} = await import('react-dom')

async function mount(t: TestContext, field: ReactNode) {
  const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  client.setQueryData(meQuery.queryKey, meOf({mode: 'shared', cloud: false, editor: null, self: undefined, name: null, presenceName: null, editorKey: null}))
  const api = {docId: 'p1', docType: 'post', threads: [], open: () => {}, select: () => {}}
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  t.after(async () => {
    await act(async () => root.unmount())
    client.clear()
    el.remove()
  })
  await act(async () => root.render(h(QueryClientProvider, {client}, h(CommentsContext.Provider, {value: api as never}, h('div', {className: 'pane doc'}, h('div', {className: 'doc-main'}, field))))))
  return el
}

const box = () => document.querySelector<HTMLTextAreaElement>('.comment-popover textarea')
const question = () => document.querySelector<HTMLElement>('[role="dialog"].confirm-dialog')
const press = (key: string) => act(async () => void document.activeElement!.dispatchEvent(new win.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}) as unknown as Event))
const type = (text: string) =>
  act(async () => {
    const el = box()!
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, text)
    el.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  })

/** From an open composer: Escape asks, Escape again keeps the words, Discard throws them away. */
async function asksFirst() {
  box()!.focus()
  await type('Half a thought')
  await press('Escape')
  assert.ok(question(), 'Escape asks before the words go')
  assert.equal(question()!.getAttribute('aria-label'), 'Discard comment?')
  assert.ok(question()!.contains(document.activeElement), 'the focus is in the question')
  assert.equal(box()?.value, 'Half a thought', 'nothing is thrown away while it asks')

  await press('Escape')
  assert.ok(!question(), 'Escape again puts the question away')
  assert.equal(box()?.value, 'Half a thought', 'and keeps the words')
  assert.ok(document.activeElement === box(), 'the focus is back in the comment')

  await press('Escape')
  assert.ok(question())
  await act(async () => question()!.querySelector<HTMLButtonElement>('.btn.danger')!.click())
  assert.ok(!question())
}

test("Escape in a field's half-written comment asks, and only Discard throws it away", async (t) => {
  const el = await mount(t, h(FieldComments, {path: 'title', title: 'Title'}))
  await act(async () => el.querySelector<HTMLElement>('.comment-add')!.click())
  await asksFirst()
  assert.ok(!box(), 'the composer closed')
})

test('Escape in a half-written comment on selected text asks, and only Discard throws it away', async (t) => {
  const done: boolean[] = []
  const draft = {text: 'words', box: new win.DOMRect(0, 0, 10, 10) as unknown as DOMRect}
  await mount(t, h(CommentOffer, {field: 'body', title: 'Body', offer: null, draft, selection: () => null, onStart: () => {}, onDone: (sent: boolean) => done.push(sent)}))
  await asksFirst()
  assert.deepEqual(done, [false], 'closed once, by Discard')
})

test('in Compare versions, a comment on selected text is over the comparison, from its button to its question', async (t) => {
  const at = new win.DOMRect(0, 0, 10, 10) as unknown as DOMRect
  const offered = (o: {offer: {box: DOMRect; overlap: boolean} | null; draft: {text: string; box: DOMRect} | null}) =>
    // Drawn on the page, as CompareVersions is, not in the pane.
    createPortal(h('div', {className: 'compare-backdrop'}, h(CommentOffer, {field: 'body', title: 'Body', selection: () => null, onStart: () => {}, onDone: () => {}, ...o})), document.body)
  await mount(t, offered({offer: {box: at, overlap: false}, draft: null}))
  assert.ok(document.querySelector('.inline-comment-add')?.closest('.compare-backdrop'), '"Add comment" by the selection')
  await mount(t, offered({offer: null, draft: {text: 'words', box: at}}))
  box()!.focus()
  await type('Half a thought')
  await press('Escape')
  assert.ok(box()?.closest('.compare-backdrop'), 'the comment')
  assert.ok(question()?.closest('.compare-backdrop'), 'its question')
})

test('Escape in an empty comment closes it without asking', async (t) => {
  const el = await mount(t, h(FieldComments, {path: 'title', title: 'Title'}))
  await act(async () => el.querySelector<HTMLElement>('.comment-add')!.click())
  box()!.focus()
  await press('Escape')
  assert.ok(!question())
  assert.ok(!box())
})
