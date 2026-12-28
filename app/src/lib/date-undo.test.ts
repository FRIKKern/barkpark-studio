// A real document pane with an offline draft, as in codelist-pane.test.ts.
// Observe both the controlled inputs and the document that would be sent.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import type {Doc, Schema} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
const href = '/structure/post;p1'
const win = new Window({url: `http://localhost${href}`})
const globals = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = (win as unknown as Record<string, unknown>)[name]
}
class Quiet extends EventTarget { close() {} }
const offline = async () => { throw new Error('no network in this test') }
for (const [name, value] of Object.entries({
  window: win, document: win.document, location: win.location, CSS: win.CSS, getSelection: win.getSelection,
  requestAnimationFrame: (frame: FrameRequestCallback) => win.setTimeout(() => frame(win.performance.now()), 16),
  cancelAnimationFrame: win.clearTimeout, EventSource: Quiet, fetch: offline, Worker: undefined,
  BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
Object.defineProperty(globalThis.navigator, 'onLine', {configurable: true, value: false})
const interval = globalThis.setInterval
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval
after(() => win.happyDOM.close())

const {DocumentPane} = await import('../components/DocumentPane.tsx')
const {docQuery, publishedQuery, schemasQuery} = await import('./data.ts')
const {meQuery} = await import('./session.ts')
const {forgetEdits} = await import('./edits.ts')
const {createRoot} = await import('react-dom/client')

const first = '2027-06-10'
const next = '2027-06-11'
const schema: Schema = {name: 'post', title: 'Post', fields: [
  {name: 'title', title: 'Title', type: 'string'},
  {name: 'day', title: 'Day', type: 'date'},
]}
const post: Doc = {_id: 'drafts.p1', _publishedId: 'p1', _type: 'post', _rev: 'r1', _draft: true, _hasPublished: true, _updatedAt: '', title: 'Spring', day: first}
const key = docQuery('post', 'p1').queryKey
const frame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))

async function open(t: TestContext) {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [schema])
  qc.setQueryData(key, {...post})
  qc.setQueryData(publishedQuery('post', 'p1').queryKey, {...post, _id: 'p1', _draft: false} as never)
  qc.setQueryData(meQuery.queryKey, {canWrite: true, canPublish: true, signIn: 'shared'} as never)
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: [href]})})
  router.navigate = async () => {}
  await router.load()
  const host = win.document.createElement('div')
  win.document.body.append(host)
  const root = createRoot(host as unknown as Element)
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
    forgetEdits()
    qc.clear()
  })
  const pane = h(DocumentPane, {panes: [{kind: 'doc' as const, type: 'post', id: 'p1'}], index: 0, closeHref: '/structure/post', header: 'Post', closeIcon: null})
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, pane))))
  await frame()
  const box = (id: string) => {
    const input = [...host.querySelectorAll('input')].find((el) => el.id === id)
    assert.ok(input, `missing ${id}`)
    return input
  }
  const paste = async (id: string, text: string) => {
    await act(async () => box(id).focus())
    await act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(box(id), text)
      box(id).dispatchEvent(new win.InputEvent('input', {bubbles: true, inputType: 'insertFromPaste'}))
    })
    await frame()
  }
  const draft = () => qc.getQueryData<Doc>(key)!
  const press = async (key: string, mods: {ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean} = {}) => {
    const event = key.startsWith('history')
      ? new win.InputEvent('beforeinput', {bubbles: true, cancelable: true, inputType: key})
      : new win.KeyboardEvent('keydown', {bubbles: true, cancelable: true, key, ...mods})
    await act(async () => { win.document.activeElement!.dispatchEvent(event) })
    await frame() // DocumentPane moves focus here, which can commit the date on blur.
    if (key !== 'Enter') assert.ok(event.defaultPrevented)
  }
  const check = (title: string, day: string, shown = day) => {
    assert.equal(draft().title, title)
    assert.equal(draft().day, day)
    assert.equal(box('title').value, title)
    assert.equal(box('day').value, shown)
  }
  await paste('title', 'Summer')
  await paste('day', next)
  check('Summer', first, next)
  return {box, paste, press, check, draft, qc}
}

for (const via of ['Cmd', 'Ctrl', 'menu']) {
  test(`${via} Undo restores the pasted date locally before the document undoes the title`, async (t) => {
    const p = await open(t)
    const undo = () => via === 'menu' ? p.press('historyUndo') : p.press('z', {metaKey: via === 'Cmd', ctrlKey: via === 'Ctrl'})
    const before = p.draft()
    await undo()
    p.check('Summer', first)
    assert.equal(win.document.activeElement, p.box('day'))
    assert.equal(p.draft(), before, 'no document write')
    await undo()
    p.check('Spring', first)
    assert.equal(win.document.activeElement, p.box('title'))
    await p.press('y', {ctrlKey: true})
    p.check('Summer', first)
  })
}

for (const via of ['Enter', 'blur']) {
  test(`after ${via}, document Undo and Redo change the date and keep the title`, async (t) => {
    const p = await open(t)
    if (via === 'Enter') await p.press('Enter')
    else {
      await act(async () => p.box('title').focus())
      await frame()
    }
    p.check('Summer', next)
    await p.press('z', {ctrlKey: true})
    p.check('Summer', first)
    assert.equal(win.document.activeElement, p.box('day'))
    await p.press('historyRedo')
    p.check('Summer', next)
  })
}

test('an empty or invalid date keeps Redo out of the title until Undo clears the local edit', async (t) => {
  const p = await open(t)
  await p.press('z', {metaKey: true})
  await p.press('z', {metaKey: true})
  p.check('Spring', first)
  for (const text of ['', '2027-06-']) {
    await p.paste('day', text)
    await p.press('Z', {metaKey: true, shiftKey: true})
    await p.press('historyRedo')
    p.check('Spring', first, text)
    await p.press('historyUndo')
    p.check('Spring', first)
    assert.equal(p.box('day').hasAttribute('aria-invalid'), false)
  }
  await p.press('historyRedo')
  p.check('Summer', first)
})

test('a new date from outside replaces the local edit and becomes the next Undo baseline', async (t) => {
  const p = await open(t)
  const incoming = '2027-06-12'
  await act(async () => { p.qc.setQueryData(key, {...p.draft(), _rev: 'r2', day: incoming} as Doc) })
  await frame()
  p.check('Summer', incoming)
  await p.paste('day', next)
  await p.press('historyUndo')
  p.check('Summer', incoming)
  await act(async () => p.box('title').focus())
  await frame()
  p.check('Summer', incoming)
})
