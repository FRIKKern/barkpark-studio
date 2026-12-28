// B05: the codelist field's search box in the real document pane, on the real save (offline: nothing is
// sent), in happy-dom. What is typed there is not in the document until it is stored, so the document's
// undo knows nothing of it, and a box taken off the page (Back in the browser) must hand it over. The box alone: tests/codelist-input.vitest.ts.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, useEffect, type ReactNode} from 'react'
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
const {docQuery, schemasQuery} = await import('./data.ts')
const {meQuery} = await import('./session.ts')
const {forgetEdits} = await import('./edits.ts')
const {createRoot} = await import('react-dom/client')

const country: Field = {name: 'country', title: 'Country', type: 'codelist', codelistId: 'demo:list'}
const schema: Schema = {name: 'post', title: 'Post', fields: [{name: 'title', title: 'Title', type: 'string'}, country, {name: 'cards', title: 'Cards', type: 'arrayOf', of: {name: 'card', type: 'composite', fields: [country]}}]}
// Over 100 codes, none with codes below: the search box.
const list = {codelistId: 'demo:list', name: 'Demo', values: [['NO', 'Norway'], ['SE', 'Sweden'], ...Array.from({length: 110}, (_, i) => [`Q${i}`, `Made up ${i}`])].map(([value, label]) => ({value, label, children: []}))}
const post = (id: string): Doc => ({_id: `drafts.${id}`, _publishedId: id, _type: 'post', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '', title: 'Title', country: 'NO', cards: [{_key: 'c', _type: 'card', country: 'NO'}]})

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
  const draw = (next: ReactNode) => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, next)))
  const show = (next: ReactNode) => act(async () => draw(next))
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
    qc, holder, draw, show, box, write,
    saved: (id = 'p1') => qc.getQueryData<Doc>(docQuery('post', id).queryKey)!,
    /** A key in the box; the pause: the pane moves the focus to the field an undo changed a frame later. */
    press: (key: string, held: {metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean} = {}, id?: string) => act(async () => { box(id).dispatchEvent(new win.KeyboardEvent('keydown', {bubbles: true, cancelable: true, key, ...held})); await pause(40) }),
    leave: () => act(async () => box().blur()),
    /** Who is signed in, as whoAmI's answer says; they may write unless told. */
    signIn: (me: Record<string, unknown>) => act(async () => { qc.setQueryData(meQuery.queryKey, {canWrite: true, canPublish: true, ...me} as never); await pause(20) }),
    /** Counts the writes to a document from here on. */
    writes: () => {
      const seen = {count: 0}
      qc.getQueryCache().subscribe((e) => void (e.type === 'updated' && e.action.type === 'success' && e.query.queryKey[0] === 'doc' && seen.count++))
      return seen
    },
    done: async () => { await act(async () => root.unmount()); holder.remove(); forgetEdits(); qc.clear() },
  }
}
const pane = (id = 'p1', more: {rev?: string} = {}) => h(DocumentPane, {panes: [{kind: 'doc' as const, type: 'post', id, ...more}], index: 0, closeHref: '/structure/post', header: 'Post', closeIcon: null})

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

for (const [text, code] of [['', undefined], ['SE', 'SE']] as const)
  test(`a pane that goes (Back) with ${text ? 'a whole code' : 'an emptied box'} not stored stores it, once, before it sends its last changes`, LIMIT, async () => {
    let p: Awaited<ReturnType<typeof render>>
    let before: unknown = 'not read'
    // Around the pane: its clean-up comes right before the pane's own, which sends what waits.
    const Around = ({children}: {children?: ReactNode}) => {
      useEffect(() => () => void (before = p.saved().country), [])
      return children
    }
    p = await render(h(Around, null, pane()))
    try {
      await p.write('country', text)
      assert.equal(p.saved().country, 'NO')
      const writes = p.writes()
      await p.show(null)
      assert.equal(p.saved().country, code)
      assert.equal(before, code, 'in the document before the pane sends')
      assert.equal(writes.count, 1)
      await p.show(pane())
      assert.equal(p.box().value, code ?? '')
    } finally {
      await p.done()
    }
  })

test('a half-typed search goes with the pane, and so does text given up by undo', LIMIT, async () => {
  const p = await render(pane())
  try {
    const before = p.saved()
    await p.write('country', 'swe')
    await p.show(null)
    assert.equal(p.saved(), before)
    await p.show(pane())
    await p.write('country', '')
    await p.press('z', {metaKey: true})
    await p.show(null)
    assert.equal(p.saved(), before)
  } finally {
    await p.done()
  }
})

test('a code stored with Enter as the pane goes is not stored again', LIMIT, async () => {
  const p = await render(pane())
  try {
    await p.write('country', 'SE')
    const writes = p.writes()
    const enter = p.box()
    await act(async () => {
      enter.dispatchEvent(new win.KeyboardEvent('keydown', {bubbles: true, cancelable: true, key: 'Enter'}))
      p.draw(null)
    })
    assert.equal(p.saved().country, 'SE')
    assert.equal(writes.count, 1)
  } finally {
    await p.done()
  }
})

test('the next document in the same pane never gets the text: it goes to the one it was typed in', LIMIT, async () => {
  const p = await render(pane())
  try {
    const next = p.saved('p2')
    await p.write('country', 'SE')
    await p.show(pane('p2'))
    assert.equal(p.saved('p1').country, 'SE')
    assert.equal(p.box().value, 'NO')
    await act(async () => p.box().focus())
    await p.leave()
    assert.equal(p.saved('p2'), next, 'nothing is written there')
  } finally {
    await p.done()
  }
})

test('Back to an old revision, which takes the form away and locks it, stores what the draft was given', LIMIT, async () => {
  const p = await render(pane())
  try {
    await p.write('country', '')
    await p.show(pane('p1', {rev: 'r0'}))
    assert.equal(p.saved().country, undefined)
  } finally {
    await p.done()
  }
})

test('nothing is stored from a form that turned read-only', LIMIT, async () => {
  const p = await render(pane())
  try {
    const before = p.saved()
    await p.write('country', 'SE')
    await p.signIn({signIn: 'shared', canWrite: false})
    await p.show(null)
    assert.equal(p.saved(), before)
  } finally {
    await p.done()
  }
})

for (const [who, email] of [['signed out', null], ['someone else', 'b@example.com']] as const)
  test(`nothing is stored once the person who typed it is gone (${who})`, LIMIT, async () => {
    const p = await render(pane())
    try {
      await p.signIn({signIn: 'dev', email: 'a@example.com'})
      const before = p.saved()
      await p.write('country', 'SE')
      await p.signIn({signIn: 'dev', email})
      await p.show(null)
      assert.equal(p.saved(), before)
      // The same person still there: stored.
      await p.signIn({signIn: 'dev', email: 'a@example.com'})
      await p.show(pane())
      await p.write('country', 'SE')
      await p.show(null)
      assert.equal(p.saved().country, 'SE')
    } finally {
      await p.done()
    }
  })

const ITEM = 'cards[_key=="c"]'
test("a list item's dialog closed with Escape stores its box in that item; one whose item is removed stores nothing", LIMIT, async () => {
  const p = await render(pane())
  const open = async () => {
    const row = p.holder.querySelector('button.array-item-preview')
    assert.ok(row, 'the item has a row')
    await act(async () => { row.dispatchEvent(new win.MouseEvent('click', {bubbles: true})) })
  }
  try {
    await open()
    await p.write(`${ITEM}.country`, 'SE')
    await p.press('Escape', {}, `${ITEM}.country`)
    assert.deepEqual(p.saved().cards, [{_key: 'c', _type: 'card', country: 'SE'}])
    assert.equal(p.saved().country, 'NO')
    await open()
    await p.write(`${ITEM}.country`, 'NO')
    await act(async () => { p.qc.setQueryData(docQuery('post', 'p1').queryKey, {...p.saved(), cards: []}); await pause(20) })
    assert.deepEqual(p.saved().cards, [])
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
