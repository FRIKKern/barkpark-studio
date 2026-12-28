// B05: the codelist field's search box in the real document pane, on the real save (offline: nothing is
// sent), in happy-dom. What is typed there is not in the document until it is stored, so the document's
// undo knows nothing of it. The box alone: tests/codelist-input.vitest.ts.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, type ReactNode} from 'react'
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
for (const [name, value] of Object.entries({window: win, document: win.document, location: win.location, CSS: win.CSS, getSelection: win.getSelection, requestAnimationFrame: (frame: FrameRequestCallback) => win.setTimeout(() => frame(win.performance.now()), 16), cancelAnimationFrame: win.clearTimeout, EventSource: Quiet, fetch: offline, Worker: undefined, BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
Object.defineProperty(globalThis.navigator, 'onLine', {configurable: true, value: false})
const interval = globalThis.setInterval
// The studio's page-wide clock should not keep the test process alive.
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval
after(() => win.happyDOM.close())

const {DocumentPane} = await import('../components/DocumentPane.tsx')
const {docQuery, schemasQuery} = await import('./data.ts')
const {meQuery} = await import('./session.ts')
const {forgetEdits} = await import('./edits.ts')
const {createRoot} = await import('react-dom/client')

const country = {name: 'country', title: 'Country', type: 'codelist', codelistId: 'demo:list'}
const schema: Schema = {name: 'post', title: 'Post', fields: [{name: 'title', title: 'Title', type: 'string'}, country]}
// Over 100 codes, none with codes below: the search box.
const list = {codelistId: 'demo:list', name: 'Demo', values: [['NO', 'Norway'], ['SE', 'Sweden'], ...Array.from({length: 110}, (_, i) => [`Q${i}`, `Made up ${i}`])].map(([value, label]) => ({value, label, children: []}))}
const post = (id: string): Doc => ({_id: `drafts.${id}`, _publishedId: id, _type: 'post', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '', title: 'Title', country: 'NO'})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const LIMIT = {timeout: 20_000}

async function render(node: ReactNode) {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [schema])
  for (const id of ['p1', 'p2']) qc.setQueryData(docQuery('post', id).queryKey, post(id))
  qc.setQueryData(meQuery.queryKey, {canWrite: true, canPublish: true, signIn: 'shared'} as never)
  qc.setQueryData(['codelist', 'demo:list'], list)
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: [href]})})
  router.navigate = async () => {}
  await router.load()
  const holder = win.document.createElement('div')
  win.document.body.append(holder)
  const root = createRoot(holder as unknown as Element)
  const show = (next: ReactNode) => act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, next))))
  await show(node)
  const box = (id = 'country') => {
    const el = [...holder.querySelectorAll('input')].find((input) => input.id === id)
    assert.ok(el, `${id} is drawn`)
    return el
  }
  /** The box with `text` in it, as typed there. */
  const write = async (id: string, text: string) => {
    await act(async () => box(id).focus())
    await act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(box(id), text)
      box(id).dispatchEvent(new win.InputEvent('input', {bubbles: true, inputType: text ? 'insertText' : 'deleteContentBackward'}))
    })
  }
  return {
    qc, holder, show, box, write,
    saved: (id = 'p1') => qc.getQueryData<Doc>(docQuery('post', id).queryKey)!,
    /** A key in the box; the pause: the pane moves the focus to the field an undo changed a frame later. */
    press: (key: string, held: {metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean} = {}, id?: string) => act(async () => { box(id).dispatchEvent(new win.KeyboardEvent('keydown', {bubbles: true, cancelable: true, key, ...held})); await pause(40) }),
    leave: () => act(async () => box().blur()),
    done: async () => { await act(async () => root.unmount()); holder.remove(); forgetEdits(); qc.clear() },
  }
}
const pane = (id = 'p1', more: Record<string, unknown> = {}) => h(DocumentPane, {panes: [{kind: 'doc' as const, type: 'post', id, ...more}], index: 0, closeHref: '/structure/post', header: 'Post', closeIcon: null})

for (const [text, what] of [['', 'an emptied box'], ['swe', 'a half-typed search'], ['SE', 'a whole code not stored yet']] as const)
  for (const mod of ['metaKey', 'ctrlKey'] as const)
    test(`undo (${mod}) in ${what} gives up the text and shows the stored code; the document's undo and redo come after`, LIMIT, async () => {
      const p = await render(pane())
      try {
        await p.write('title', 'New title')
        await p.write('country', text)
        await p.press('z', {[mod]: true})
        assert.equal(p.box().value, 'NO')
        assert.equal(p.saved().title, 'New title', 'the title is not undone')
        assert.equal(win.document.activeElement, p.box(), 'the caret stays in the box')
        await p.leave()
        assert.equal(p.saved().country, 'NO')
        // Nothing unsaved in the box: the document's own, as before.
        await act(async () => p.box().focus())
        await p.press('z', {[mod]: true})
        assert.equal(p.saved().title, 'Title')
        await p.press('Z', {[mod]: true, shiftKey: true})
        assert.equal(p.saved().title, 'New title')
        assert.equal(p.saved().country, 'NO')
      } finally {
        await p.done()
      }
    })

test("redo with text not stored in the box changes neither the document nor the text; undo then gives the text up", LIMIT, async () => {
  const p = await render(pane())
  try {
    await p.write('title', 'New title')
    await p.press('z', {metaKey: true}, 'title')
    assert.equal(p.saved().title, 'Title')
    await p.write('country', '')
    for (const [key, held] of [['Z', {metaKey: true, shiftKey: true}], ['Z', {ctrlKey: true, shiftKey: true}], ['y', {ctrlKey: true}]] as const) {
      await p.press(key, held)
      assert.equal(p.saved().title, 'Title', 'the title is not redone')
      assert.equal(p.saved().country, 'NO')
      assert.equal(p.box().value, '')
    }
    await p.press('z', {ctrlKey: true})
    assert.equal(p.box().value, 'NO')
    await p.press('y', {ctrlKey: true})
    assert.equal(p.saved().title, 'New title', 'nothing unsaved in the box: the redo is the document’s')
    assert.equal(p.saved().country, 'NO')
  } finally {
    await p.done()
  }
})

test("Undo from the browser's Edit menu does as the key does", LIMIT, async () => {
  const p = await render(pane())
  const menu = (inputType: string) => act(async () => { p.box().dispatchEvent(new win.InputEvent('beforeinput', {bubbles: true, cancelable: true, inputType})); await pause(40) })
  try {
    await p.write('title', 'New title')
    await p.write('country', '')
    await menu('historyUndo')
    assert.equal(p.box().value, 'NO')
    assert.equal(p.saved().title, 'New title')
    await p.leave()
    assert.equal(p.saved().country, 'NO')
    await menu('historyUndo')
    assert.equal(p.saved().title, 'Title', 'nothing unsaved in the box: the undo is the document’s')
  } finally {
    await p.done()
  }
})

test('a code stored from the box is undone by the document, as before', LIMIT, async () => {
  const p = await render(pane())
  try {
    await p.write('country', '')
    await p.leave()
    assert.equal(p.saved().country, undefined)
    await act(async () => p.box().focus())
    await p.press('z', {metaKey: true})
    assert.equal(p.saved().country, 'NO')
    assert.equal(p.box().value, 'NO')
  } finally {
    await p.done()
  }
})
