// Shift-click in the real list pane, with the rank write held until the selection is checked.
import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test} from 'node:test'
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

for (const outcome of ['saved', 'refused', 'title sort'] as const) {
  test(`Shift-click follows the visible list (${outcome})`, async (t) => {
    const sort = outcome === 'title sort' ? 'title' : RANK_SORT
    const docs = ['A', 'B', 'C', 'D'].map((id, i) => ({
      _id: id, _publishedId: id, _type: 'post', _rev: 'r1', _draft: false, _updatedAt: '', title: id, orderRank: `0|00000${i + 1}:`,
    }))
    let finish: (() => void) | undefined
    globals.saveRanks = ({data}: {data: {writes: RankWrite[]}}) => new Promise<RankSaved>((resolve, reject) => {
      const moved = data.writes.map(({id, rank}) => ({...docs.find((d) => d._id === id)!, orderRank: rank}))
      finish = () => outcome === 'saved' ? resolve({docs: moved, waiting: []}) : reject(new Error('Save failed'))
    })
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
    await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, prefs))))

    const rows = () => Array.from(box.querySelectorAll('.bulk-row'))
    const link = (id: string) => box.querySelector(`.bulk-row a[href$=";${id}"]`)!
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
