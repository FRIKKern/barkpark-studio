// Replace on a row of an array of references opens the row's search and writes nothing: the old
// reference stays in the draft until another is picked, and Escape or Cancel shows it again, as a
// single reference field does. It used to be written away at once, with no Cancel, which left an
// empty row that also held Publish. Mounted in happy-dom (as ref-row-mark.test.ts), with the
// targets and the search's answers already read.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, useState} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'

register('./tsx.hooks.mjs', import.meta.url)
globalThis.fetch = async () => {
  throw new Error('no network in this test')
}
const win = new Window({url: 'http://localhost/structure/sak;s'})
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

const {RefArrayInput} = await import('../components/RefArrayInput.tsx')
const {textSearchQuery} = await import('./data.ts')
const {createRoot} = await import('react-dom/client')

const field = {name: 'refs', title: 'Members', type: 'arrayOf', of: {type: 'reference', to: [{type: 'medlem'}]}}
const member = (id: string, title: string) => ({_id: id, _publishedId: id, _type: 'medlem', _hasPublished: true, _updatedAt: '2026-01-02T10:00:00Z', title})
const members = [member('one', 'Aster'), member('two', 'Birch'), member('three', 'Cedar')]
const row = (key: string, ref: string) => ({_key: key, _type: 'reference', _ref: ref})

/** The array over a draft that takes every write, and the writes it was given. */
async function mount(first: unknown[]) {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity}}})
  for (const doc of members) {
    qc.setQueryData(['doc', doc._id], doc)
    // A search for its whole title finds it, and only it.
    qc.setQueryData(textSearchQuery(doc.title, [{type: 'medlem', filter: {}}], '_score:desc', 50).queryKey, [doc] as never)
  }
  const writes: unknown[] = []
  function Form() {
    const [value, setValue] = useState<unknown>(first)
    const onChange = (v: unknown) => (writes.push(v), setValue(v))
    return h(RefArrayInput, {id: 'refs', field, value, onChange, openRef: () => ({href: '#', selected: false, active: false})} as never)
  }
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el as unknown as Element)
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: ['/structure/sak;s']})})
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, h(Form)))))
  const rows = () => [...el.querySelectorAll<HTMLElement>('.array-row')]
  /** What each row shows: its reference's title, or that its search is open. */
  const shown = () => rows().map((r) => (r.querySelector('[role=combobox]') ? 'search' : r.querySelector('.ref-row-preview .t')?.textContent))
  const search = () => el.querySelector<HTMLInputElement>('[role=combobox]')
  const menu = async (at: number, name: string) => {
    await act(async () => rows()[at]!.querySelector<HTMLElement>('[id$="-menuButton"]')!.click())
    const item = [...el.querySelectorAll<HTMLElement>('[role=menuitem]')].find((x) => x.textContent?.trim() === name)
    assert.ok(item, `"${name}" is in the row's menu`)
    await act(async () => item.click())
  }
  const escape = () => act(async () => void search()!.dispatchEvent(new win.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}) as unknown as Event))
  const type = async (text: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(search(), text)
      search()!.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
    })
    // The search asks once typing pauses (120 ms).
    await act(async () => void (await new Promise((done) => setTimeout(done, 200))))
  }
  /** Search for a member by its title and press the hit. */
  const choose = async (title: string) => {
    await type(title)
    const hit = [...el.querySelectorAll<HTMLElement>('[role=option]')].find((o) => o.textContent?.includes(title))
    assert.ok(hit, `"${title}" is found`)
    await act(async () => void hit.dispatchEvent(new win.MouseEvent('mousedown', {bubbles: true, cancelable: true}) as unknown as Event))
  }
  const press = (selector: string) => act(async () => {
    const button = el.querySelector<HTMLElement>(selector)
    assert.ok(button, `${selector} is drawn`)
    button.click()
  })
  return {writes, shown, search, menu, escape, type, choose, press, done: () => act(async () => (root.unmount(), el.remove(), qc.clear()))}
}

test('Replace writes nothing, and Escape shows the old reference again', async () => {
  const f = await mount([row('a', 'one'), row('b', 'two')])
  try {
    await f.menu(0, 'Replace')
    assert.deepEqual(f.writes, [], 'the old reference is still in the draft')
    assert.deepEqual(f.shown(), ['search', 'Birch'])
    assert.equal(document.activeElement, f.search(), 'typing searches at once')
    // Halfway through a search too. The first Escape closes the list, the next one the search.
    await f.type('Cedar')
    for (let i = 0; i < 2 && f.search(); i++) await f.escape()
    assert.deepEqual(f.shown(), ['Aster', 'Birch'])
    assert.ok(document.activeElement?.closest('.ref-row-preview'), 'the focus is on the row')
    assert.deepEqual(f.writes, [], 'Escape writes nothing')
  } finally {
    await f.done()
  }
})

test('Cancel shows the old reference again and writes nothing', async () => {
  const f = await mount([row('a', 'one'), row('b', 'two')])
  try {
    await f.menu(1, 'Replace')
    await f.type('Cedar')
    await f.press('[aria-label="Cancel"]')
    assert.deepEqual(f.shown(), ['Aster', 'Birch'])
    assert.deepEqual(f.writes, [])
  } finally {
    await f.done()
  }
})

test('a pick after Replace writes once: the new reference, on the same _key', async () => {
  const f = await mount([row('a', 'one'), row('b', 'two')])
  try {
    await f.menu(0, 'Replace')
    await f.choose('Cedar')
    assert.deepEqual(f.writes, [[row('a', 'three'), row('b', 'two')]])
    assert.deepEqual(f.shown(), ['Cedar', 'Birch'])
  } finally {
    await f.done()
  }
})

test('picking the reference the row already has closes the search', async () => {
  const f = await mount([row('a', 'one')])
  try {
    await f.menu(0, 'Replace')
    await f.choose('Aster')
    assert.deepEqual(f.writes, [[row('a', 'one')]])
    assert.deepEqual(f.shown(), ['Aster'])
  } finally {
    await f.done()
  }
})

test('a row stored as a bare id is left as it is until a pick', async () => {
  const f = await mount(['one', 'two'])
  try {
    await f.menu(0, 'Replace')
    assert.deepEqual(f.shown(), ['search', 'Birch'])
    await f.press('[aria-label="Cancel"]')
    assert.deepEqual(f.shown(), ['Aster', 'Birch'])
    assert.deepEqual(f.writes, [])
    await f.menu(0, 'Replace')
    await f.choose('Cedar')
    assert.equal(f.writes.length, 1)
    assert.deepEqual((f.writes[0] as {_ref: string}[]).map((x) => x._ref), ['three', 'two'])
  } finally {
    await f.done()
  }
})

test('a new empty row is added, picked for and removed as before', async () => {
  const f = await mount([row('a', 'one')])
  try {
    await f.press('.add-item')
    assert.deepEqual(f.shown(), ['Aster', 'search'])
    const added = (f.writes[0] as {_key: string}[])[1]!
    await f.choose('Birch')
    assert.deepEqual(f.writes.slice(1), [[row('a', 'one'), row(added._key, 'two')]])
    await f.menu(1, 'Remove')
    assert.deepEqual(f.writes.slice(2), [[row('a', 'one')]])
    assert.deepEqual(f.shown(), ['Aster'])
  } finally {
    await f.done()
  }
})
