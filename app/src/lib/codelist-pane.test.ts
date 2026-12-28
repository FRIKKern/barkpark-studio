// B05: the codelist field's search box in the real document pane, on the real save (offline: nothing is
// sent), in happy-dom. A whole code or an emptied box is in the document at once, so Back in the browser
// loses nothing; a half-typed search never is, and the document's undo knows nothing of it.
// The box alone: tests/codelist-input.vitest.ts.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, type ReactNode} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import type {Doc, Field, Schema} from './data.ts'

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
const {BlockObjectDialog} = await import('../components/BlockObjectDialog.tsx')
const {docQuery, publishedQuery, schemasQuery} = await import('./data.ts')
const {meQuery} = await import('./session.ts')
const {forgetEdits} = await import('./edits.ts')
const {createRoot} = await import('react-dom/client')

const country: Field = {name: 'country', title: 'Country', type: 'codelist', codelistId: 'demo:list'}
const schema: Schema = {name: 'post', title: 'Post', fields: [{name: 'title', title: 'Title', type: 'string'}, country, {name: 'cards', title: 'Cards', type: 'arrayOf', of: {name: 'card', type: 'composite', fields: [country]}}]}
// Over 100 codes, none with codes below: the search box.
const list = {codelistId: 'demo:list', name: 'Demo', values: [['NO', 'Norway'], ['SE', 'Sweden'], ...Array.from({length: 110}, (_, i) => [`Q${i}`, `Made up ${i}`])].map(([value, label]) => ({value, label, children: []}))}
const post = (id: string): Doc => ({_id: `drafts.${id}`, _publishedId: id, _type: 'post', _rev: 'r1', _draft: true, _hasPublished: true, _updatedAt: '', title: 'Title', country: 'NO', cards: [{_key: 'c', _type: 'card', country: 'NO'}]})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const LIMIT = {timeout: 20_000}

async function render(node: ReactNode) {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [schema])
  // The published version has the same code as the draft: only the box's own text could differ.
  qc.setQueryData(docQuery('post', 'p1').queryKey, post('p1'))
  qc.setQueryData(publishedQuery('post', 'p1').queryKey, {...post('p1'), _id: 'p1', _draft: false} as never)
  qc.setQueryData(meQuery.queryKey, {canWrite: true, canPublish: true, signIn: 'shared'} as never)
  qc.setQueryData(['codelist', 'demo:list'], list)
  const routerAt = async (url: string) => {
    const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: [url]})})
    router.navigate = async () => {}
    await router.load()
    return router
  }
  let router = await routerAt(href)
  const holder = win.document.createElement('div')
  win.document.body.append(holder)
  const root = createRoot(holder as unknown as Element)
  const show = async (next: ReactNode) => {
    await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, next))))
    await act(() => pause(20))
  }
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
      await pause(20) // the stored value is drawn a tick later
    })
  }
  return {
    holder, show, box, write,
    saved: () => qc.getQueryData<Doc>(docQuery('post', 'p1').queryKey)!,
    /** The same pane at another URL, as Back and Forward between Draft and Published have it. */
    at: async (url: string) => { router = await routerAt(url); await show(pane()) },
    /** A key in the box; the pause: the pane moves the focus to the field an undo changed a frame later. */
    press: (key: string, held: {metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean} = {}, id?: string) => act(async () => { box(id).dispatchEvent(new win.KeyboardEvent('keydown', {bubbles: true, cancelable: true, key, ...held})); await pause(40) }),
    done: async () => { await act(async () => root.unmount()); holder.remove(); forgetEdits(); qc.clear() },
  }
}
const pane = () => h(DocumentPane, {panes: [{kind: 'doc' as const, type: 'post', id: 'p1'}], index: 0, closeHref: '/structure/post', header: 'Post', closeIcon: null})

for (const mod of ['metaKey', 'ctrlKey'] as const)
  test(`undo (${mod}) in a half-typed search gives up the text and shows the stored code; the document's undo and redo come after`, LIMIT, async () => {
    const p = await render(pane())
    try {
      await p.write('title', 'New title')
      await p.write('country', 'swe')
      await p.press('z', {[mod]: true})
      assert.equal(p.box().value, 'NO')
      assert.equal(p.saved().title, 'New title', 'the title is not undone')
      assert.equal(win.document.activeElement, p.box(), 'the caret stays in the box')
      // No search in the box: the document's own, as before.
      await p.press('z', {[mod]: true})
      assert.equal(p.saved().title, 'Title')
      await p.press('Z', {[mod]: true, shiftKey: true})
      assert.equal(p.saved().title, 'New title')
      assert.equal(p.saved().country, 'NO')
    } finally {
      await p.done()
    }
  })

test('redo in a half-typed search changes neither the document nor the text; undo then gives the text up', LIMIT, async () => {
  const p = await render(pane())
  try {
    await p.write('title', 'New title')
    await p.press('z', {metaKey: true}, 'title')
    assert.equal(p.saved().title, 'Title')
    await p.write('country', 'swe')
    for (const [key, held] of [['Z', {metaKey: true, shiftKey: true}], ['Z', {ctrlKey: true, shiftKey: true}], ['y', {ctrlKey: true}]] as const) {
      await p.press(key, held)
      assert.equal(p.saved().title, 'Title', 'the title is not redone')
      assert.equal(p.saved().country, 'NO')
      assert.equal(p.box().value, 'swe')
    }
    await p.press('z', {ctrlKey: true})
    assert.equal(p.box().value, 'NO')
    await p.press('y', {ctrlKey: true})
    assert.equal(p.saved().title, 'New title', 'no search in the box: the redo is the document’s')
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
    await p.write('country', 'swe')
    await menu('historyUndo')
    assert.equal(p.box().value, 'NO')
    assert.equal(p.saved().title, 'New title')
    await menu('historyUndo')
    assert.equal(p.saved().title, 'Title', 'no search in the box: the undo is the document’s')
    assert.equal(p.saved().country, 'NO')
  } finally {
    await p.done()
  }
})

for (const [text, code] of [['', undefined], ['SE', 'SE']] as const) {
  const what = text ? 'a whole code' : 'an emptied box'
  test(`${what} is stored without leaving the box, and undone by the document`, LIMIT, async () => {
    const p = await render(pane())
    try {
      await p.write('country', text)
      assert.equal(p.saved().country, code)
      await p.press('z', {metaKey: true})
      assert.equal(p.saved().country, 'NO')
      assert.equal(p.box().value, 'NO')
    } finally {
      await p.done()
    }
  })

  test(`${what} is still in the draft after Back to Published and Forward, and after the pane goes, the box never left`, LIMIT, async () => {
    const p = await render(pane())
    try {
      await p.write('country', text)
      await p.at(`${href}?perspective=published`)
      assert.equal(p.box().value, 'NO', 'Published shows its own')
      assert.equal(p.saved().country, code)
      await p.at(href)
      assert.equal(p.box().value, code ?? '')
      await p.show(null)
      assert.equal(p.saved().country, code)
    } finally {
      await p.done()
    }
  })
}

test('a half-typed search is gone after Back to Published and Forward, and is not stored as the pane goes', LIMIT, async () => {
  const p = await render(pane())
  try {
    const before = p.saved()
    await p.write('country', 'swe')
    await p.at(`${href}?perspective=published`)
    assert.equal(p.box().value, 'NO')
    await p.at(href)
    assert.equal(p.box().value, 'NO')
    await p.write('country', 'swe')
    await p.show(null)
    assert.equal(p.saved(), before)
  } finally {
    await p.done()
  }
})

const ITEM = 'cards[_key=="c"]'
test("a whole code in a list item's dialog is stored in that item at once", LIMIT, async () => {
  const p = await render(pane())
  try {
    const row = p.holder.querySelector('button.array-item-preview')
    assert.ok(row, 'the item has a row')
    await act(async () => { row.dispatchEvent(new win.MouseEvent('click', {bubbles: true})) })
    await p.write(`${ITEM}.country`, 'SE')
    assert.deepEqual(p.saved().cards, [{_key: 'c', _type: 'card', country: 'SE'}])
    assert.equal(p.saved().country, 'NO')
  } finally {
    await p.done()
  }
})

for (const how of ['Escape', 'a click beside it'] as const)
  test(`a rich-text object's dialog closed with ${how} hands over the code typed in its box`, LIMIT, async () => {
    const at = 'body[_key=="x"]'
    let value: unknown = 'still open'
    const request = {type: 'card', title: 'Card', inline: false, error: null, fields: [country], value: {type: 'card', country: 'NO'}}
    const p = await render(h('div', {className: 'pane doc'}, h('div', {className: 'doc-main'}, h(BlockObjectDialog, {request, path: at, openRef: () => ({href: '#', selected: false, active: false}), onDone: (v: unknown) => void (value = v)}))))
    try {
      await p.write(`${at}.country`, 'SE')
      if (how === 'Escape') await p.press('Escape', {}, `${at}.country`)
      else await act(async () => { p.holder.querySelector('.dialog-backdrop')!.dispatchEvent(new win.MouseEvent('mousedown', {bubbles: true, cancelable: true})) })
      assert.deepEqual(value, {type: 'card', country: 'SE'})
    } finally {
      await p.done()
    }
  })
