import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import type {Doc, Schema} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
const href = '/structure/article;gate'
const win = new Window({url: 'http://localhost' + href})
after(() => win.happyDOM.close())
const g = globalThis as Record<string, unknown>
for (const k of Object.getOwnPropertyNames(win)) {
  if (!(k in g)) g[k] = (win as unknown as Record<string, unknown>)[k]
}
Object.defineProperty(globalThis, 'navigator', {configurable: true, value: win.navigator})
Object.assign(g, {
  window: win, document: win.document, CSS: win.CSS, ClipboardItem: win.ClipboardItem, Blob: win.Blob,
  EventSource: class extends EventTarget { close() {} }, BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true,
  fetch: async () => { throw new Error('no network in this test') },
})
const interval = globalThis.setInterval
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval
const {DocumentPane} = await import('../components/DocumentPane.tsx')
const {docQuery, schemasQuery} = await import('./data.ts')
const {revisionQuery} = await import('./history.ts')
const {parsePanes, withView} = await import('./panes.ts')
const {SANITY_TYPE} = await import('./clipboard.ts')
const {createRoot} = await import('react-dom/client')

for (const view of ['selected revision', 'current document', 'missing revision']) {
  test(`Copy document with a ${view}`, async (t) => {
    const history = view !== 'current document'
    const schema: Schema = {name: 'article', title: 'Article', fields: [{name: 'title', type: 'string'}, {name: 'summary', type: 'string'}]}
    const current = {title: 'New gate', summary: 'Only in the latest draft'}
    const earlier = {title: 'Old gate'}
    const doc: Doc = {_id: 'drafts.gate', _publishedId: 'gate', _type: 'article', _draft: true, _hasPublished: false, _rev: 'r2', _updatedAt: '', ...current}
    const qc = new QueryClient({defaultOptions: {queries: {enabled: false, retry: false, staleTime: Infinity, gcTime: Infinity}}})
    qc.setQueryData(schemasQuery.queryKey, [schema])
    qc.setQueryData(docQuery('article', 'gate').queryKey, doc)
    qc.setQueryData(revisionQuery('r1').queryKey, () => view === 'missing revision' ? null : {id: 'r1', action: 'update', timestamp: '2026-01-01T12:00:00Z', content: earlier})
    const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: [href]})})
    await router.load()
    const el = document.body.appendChild(document.createElement('div'))
    const root = createRoot(el)
    t.after(async () => { await act(async () => root.unmount()); qc.clear() })
    const panes = [{kind: 'doc' as const, type: 'article', id: 'gate', ...(history && {inspect: 'history', rev: 'r1'})}]
    await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never,
      h(DocumentPane, {panes, index: 0, closeHref: '/structure/article', header: 'Article', closeIcon: null}),
    ))))
    await act(async () => el.querySelector<HTMLButtonElement>('[data-doc-actions]')!.click())
    const copy = [...el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent.trim() === 'Copy document')
    assert.ok(copy)
    if (view === 'missing revision') return assert.equal(copy.disabled, true)
    await act(async () => copy.click())
    const [item] = await win.navigator.clipboard.read()
    const payload = JSON.parse(await (await item!.getType(SANITY_TYPE)).text())
    assert.deepEqual(payload.value, {_type: 'article', ...(history ? earlier : current)})
    assert.deepEqual(payload.barkpark.fields.map((f: {value?: string}) => f.value), history ? [earlier.title, undefined] : [current.title, current.summary])
  })
}

// The tabs beside the form show today's document, whichever version History has picked.
for (const [tab, held] of [['json', true], ['preview', true], ['json', false]] as const) {
  test(`Copy document on the ${tab} tab with ${held ? 'an earlier' : 'a missing'} revision picked`, async (t) => {
    const schema: Schema = {name: 'article', title: 'Article', preview: 'http://localhost/articles/:slug', previewView: {}, fields: [{name: 'title', type: 'string'}, {name: 'slug', type: 'string'}]}
    const current = {title: 'New gate', slug: 'new-gate'}
    const earlier = {title: 'Old gate', slug: 'old-gate'}
    const doc: Doc = {_id: 'drafts.gate', _publishedId: 'gate', _type: 'article', _draft: true, _hasPublished: false, _rev: 'r2', _updatedAt: '', ...current}
    const qc = new QueryClient({defaultOptions: {queries: {enabled: false, retry: false, staleTime: Infinity, gcTime: Infinity}}})
    qc.setQueryData(schemasQuery.queryKey, [schema])
    qc.setQueryData(docQuery('article', 'gate').queryKey, doc)
    qc.setQueryData(revisionQuery('r1').queryKey, () => held ? {id: 'r1', action: 'update', timestamp: '2026-01-01T12:00:00Z', content: earlier} : null)
    const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: [href]})})
    await router.load()
    const el = document.body.appendChild(document.createElement('div'))
    const root = createRoot(el)
    t.after(async () => { await act(async () => root.unmount()); qc.clear() })
    // Changing tab is a new URL: the picked revision stays in it.
    const picked = parsePanes('article;gate,inspect=history,rev=r1')
    const open = async (view: string) => {
      const panes = parsePanes(withView(picked, 2, view).replace('/structure/', ''))
      assert.equal((panes[2] as {rev?: string}).rev, 'r1')
      await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never,
        h(DocumentPane, {panes, index: 2, closeHref: '/structure/article', header: 'Article', closeIcon: null}),
      ))))
    }
    const copied = async () => {
      await act(async () => el.querySelector<HTMLButtonElement>('[data-doc-actions]')!.click())
      const copy = [...el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent.trim() === 'Copy document')
      assert.ok(copy)
      if (copy.disabled) return 'disabled'
      await act(async () => copy.click())
      const [item] = await win.navigator.clipboard.read()
      return JSON.parse(await (await item!.getType(SANITY_TYPE)).text()).value
    }
    await open('')
    await open(tab)
    if (tab === 'json') assert.equal(JSON.parse(el.querySelector('.json-view')!.textContent!).title, 'New gate')
    else assert.match(el.querySelector('[data-testid="preview-view"]')!.getAttribute('src')!, /\/articles\/new-gate\?/)
    assert.deepEqual(await copied(), {_type: 'article', ...current})
    await open('')
    assert.deepEqual(await copied(), held ? {_type: 'article', ...earlier} : 'disabled')
  })
}
