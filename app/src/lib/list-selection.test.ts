// Shift-click in the real list pane, with the rank write held until the selection is checked.
import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {parsePanes} from './panes.ts'
import {RANK_SORT} from './order-rank.ts'
import type {RankSaved, RankWrite} from './order-save.ts'

register('./tsx.hooks.mjs', import.meta.url)
registerHooks({
  resolve(name, context, next) {
    if (name === '../lib/order-save') return {url: 'data:text/javascript,export const saveRanks = (args) => globalThis.saveRanks(args)', shortCircuit: true}
    return next(name, context)
  },
})
const win = new Window({url: 'http://localhost/structure/post'})
const globals = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = (win as unknown as Record<string, unknown>)[name]
}
Object.assign(globals, {
  window: win, document: win.document, location: win.location, CSS: win.CSS, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: win.requestAnimationFrame.bind(win), cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
  EventSource: class extends EventTarget { close() {} }, BroadcastChannel: undefined,
  fetch: async () => { throw new Error('no network in this test') },
})
const interval = globalThis.setInterval
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval
after(() => win.happyDOM.close())

const {Structure} = await import('../components/Structure.tsx')
const {ListPrefsContext} = await import('./list-prefs.ts')
const {deskQuery, listQuery, schemasQuery} = await import('./data.ts')
const {meQuery} = await import('./session.ts')
const {createRoot} = await import('react-dom/client')
const {ToastHost} = await import('../components/Toasts.tsx')
const {MAX_SELECTED} = await import('./bulk.ts')

async function mount(t: TestContext, names: string[], sort: 'title' | typeof RANK_SORT = 'title') {
  const docs = names.map((id, i) => ({
    _id: id, _publishedId: id, _type: 'post', _rev: 'r1', _draft: false, _updatedAt: '', title: id, orderRank: `0|${String(i + 1).padStart(6, '0')}:`,
  }))
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [{name: 'post', title: 'Post', fields: [{name: 'title', title: 'Title', type: 'string'}]}])
  qc.setQueryData(deskQuery.queryKey, null)
  qc.setQueryData(meQuery.queryKey, {canWrite: true, canPublish: true} as never)
  qc.setQueryData(listQuery('post', sort).queryKey, {docs, hasMore: false})
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: ['/structure/post']})})
  await router.load()
  const box = document.body.appendChild(document.createElement('div'))
  const root = createRoot(box)
  t.after(async () => { await act(async () => root.unmount()); box.remove(); qc.clear() })
  const list = h(Structure, {panes: parsePanes('post'), widthHint: 1400})
  const prefs = h(ListPrefsContext.Provider, {value: {prefs: {post: {sort}}, set: () => {}}}, list)
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, prefs, h(ToastHost)))))

  const rows = () => Array.from(box.querySelectorAll('.bulk-row'))
  const link = (id: string) => box.querySelector(`.bulk-row a[href$=";${id}"]`)!
  const click = (id: string, key: 'ctrlKey' | 'shiftKey') => act(async () => {
    link(id).dispatchEvent(new win.MouseEvent('click', {bubbles: true, cancelable: true, [key]: true}) as unknown as Event)
  })
  const search = (text: string) => act(async () => {
    const input = box.querySelector<HTMLInputElement>('.list input[type="search"]')!
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new win.InputEvent('input', {bubbles: true}) as unknown as Event)
  })
  const picked = (id: string) => link(id).closest('.bulk-row')!.hasAttribute('data-picked')
  return {docs, box, rows, link, click, search, picked}
}

for (const outcome of ['saved', 'refused', 'title sort'] as const) {
  test(`Shift-click follows the visible list (${outcome})`, async (t) => {
    const sort = outcome === 'title sort' ? 'title' : RANK_SORT
    const {docs, box, rows, link} = await mount(t, ['A', 'B', 'C', 'D'], sort)
    let finish: (() => void) | undefined
    globals.saveRanks = ({data}: {data: {writes: RankWrite[]}}) => new Promise<RankSaved>((resolve, reject) => {
      const moved = data.writes.map(({id, rank}) => ({...docs.find((d) => d._id === id)!, orderRank: rank}))
      finish = () => outcome === 'saved' ? resolve({docs: moved, waiting: []}) : reject(new Error('Save failed'))
    })
    const ids = (items: Element[]) => items.map((row) => row.querySelector('a')!.getAttribute('href')!.split(';').at(-1)).join('')
    const range = async (order: string, selected: string) => {
      assert.equal(ids(rows()), order)
      await act(async () => void link('A').dispatchEvent(new win.MouseEvent('click', {bubbles: true, ctrlKey: true}) as unknown as Event))
      await act(async () => void link('D').dispatchEvent(new win.MouseEvent('click', {bubbles: true, shiftKey: true}) as unknown as Event))
      assert.equal(ids(rows().filter((row) => row.hasAttribute('data-picked'))), selected)
      await act(async () => void link('A').dispatchEvent(new win.KeyboardEvent('keydown', {bubbles: true, key: 'Escape'}) as unknown as Event))
    }
    await range('ABCD', 'ABCD')
    if (sort === 'title') return
    for (const key of [' ', 'ArrowUp', 'ArrowUp', ' ']) {
      const handle = box.querySelector('[data-order-id="D"] .order-handle')!
      await act(async () => void handle.dispatchEvent(new win.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}) as unknown as Event))
    }
    assert.ok(finish)
    await range('ADBC', 'AD')
    await act(async () => finish!())
    if (outcome === 'saved') await range('ADBC', 'AD')
    else await range('ABCD', 'ABCD')
  })
}

for (const overflow of [false, true]) {
  test(`Shift-click upwards ${overflow ? 'keeps the nearest rows and warns' : 'fits exactly without a warning'}`, async (t) => {
    const names = Array.from({length: MAX_SELECTED}, (_, i) => `item${String(i).padStart(3, '0')}`)
    const {box, click, search, picked} = await mount(t, [...names, 'last'])
    // Reach the last row without depending on scroll geometry in happy-dom.
    await search('last')
    await click('last', 'ctrlKey')
    await search('')
    await click(overflow ? 'item000' : 'item001', 'shiftKey')
    assert.equal(box.querySelector('.bulk-count')!.textContent, `${MAX_SELECTED} selected`)
    assert.equal(picked('item000'), false)
    assert.equal(picked('item001'), true)
    const warning = () => box.querySelector('.toast[data-tone="caution"] strong')?.textContent
    if (!overflow) {
      assert.equal(warning(), undefined)
      await click('item002', 'shiftKey') // Already selected, even at the limit.
      assert.equal(warning(), undefined)
      await click('item000', 'shiftKey')
    }
    assert.equal(warning(), `Selection limit reached (${MAX_SELECTED})`)
    assert.equal(picked('item000'), false)
    const nearest = names.at(-1)!
    await search(nearest)
    assert.equal(picked(nearest), true)
    await act(async () => box.querySelector<HTMLButtonElement>('.toast[data-tone="caution"] button')!.click())
  })
}

test('Shift-click keeps a tick and starts a new range when search hides the previous row', async (t) => {
  const {click, search, picked, link} = await mount(t, ['keepA', 'keepB', 'keepC', 'other'])
  await click('keepA', 'ctrlKey')
  await click('other', 'ctrlKey')
  await search('keep')
  assert.equal(link('other'), null)
  await click('keepA', 'shiftKey')
  assert.equal(picked('keepA'), true)
  assert.equal(picked('keepB'), false)
  await click('keepC', 'shiftKey')
  assert.equal(picked('keepB'), true)
  assert.equal(picked('keepC'), true)
})

test('Shift-click upwards skips the new first row and warns while the reorder is saving', async (t) => {
  const middle = Array.from({length: MAX_SELECTED - 3}, (_, i) => `item${i}`)
  const {docs, box, rows, link, click, search, picked} = await mount(t, ['first', 'second', ...middle, 'tailNear', 'tailLast'], RANK_SORT)
  let finish: (() => void) | undefined
  globals.saveRanks = ({data}: {data: {writes: RankWrite[]}}) => new Promise<RankSaved>((resolve) => {
    const moved = data.writes.map(({id, rank}) => ({...docs.find((d) => d._id === id)!, orderRank: rank}))
    finish = () => resolve({docs: moved, waiting: []})
  })
  await act(async () => void link('second').dispatchEvent(new win.KeyboardEvent('keydown', {key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true}) as unknown as Event))
  assert.ok(finish)
  await search('tailLast')
  await click('tailLast', 'ctrlKey')
  await search('')
  // In the saved order the range to 'second' would fit exactly.
  assert.deepEqual(rows().slice(0, 2).map((row) => row.getAttribute('data-order-id')), ['second', 'first'])
  assert.equal(box.querySelector('.toast[data-tone="caution"]'), null)
  await click('second', 'shiftKey')
  assert.equal(box.querySelector('.bulk-count')!.textContent, `${MAX_SELECTED} selected`)
  assert.equal(picked('second'), false)
  assert.equal(picked('first'), true)
  assert.equal(box.querySelector('.toast[data-tone="caution"] strong')?.textContent, `Selection limit reached (${MAX_SELECTED})`)
  await search('tail')
  assert.equal(picked('tailNear'), true)
  assert.equal(picked('tailLast'), true)
  await act(async () => box.querySelector<HTMLButtonElement>('.toast[data-tone="caution"] button')!.click())
  await act(async () => finish!())
})
