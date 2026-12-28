// The structure tool's panes, ten references deep (happy-dom): post-11 as pane 2 and post-1 as
// pane 12 are two panes. Neither takes over the other's, and closing one leaves nothing behind.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import type {Doc, Schema} from './data.ts'
import {panesPath, parsePanes} from './panes.ts'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/structure/post'})
const globals = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = (win as unknown as Record<string, unknown>)[name]
}
class Quiet extends EventTarget { close() {} }
const offline = async () => { throw new Error('no network in this test') }
for (const [name, value] of Object.entries({window: win, document: win.document, location: win.location, CSS: win.CSS, getSelection: win.getSelection, requestAnimationFrame: (frame: FrameRequestCallback) => win.setTimeout(() => frame(win.performance.now()), 16), cancelAnimationFrame: win.clearTimeout, EventSource: Quiet, fetch: offline, BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
Object.defineProperty(globalThis.navigator, 'onLine', {configurable: true, value: false})
// Wide enough for a document beside the strips of the twelve panes before it.
Object.defineProperty(win.HTMLElement.prototype, 'clientWidth', {configurable: true, get: () => 1400})
const interval = globalThis.setInterval
// The studio's page-wide clock should not keep the test process alive.
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval
after(() => win.happyDOM.close())

const {Structure} = await import('../components/Structure.tsx')
const {loadDocPane} = await import('../components/DocPane.tsx')
await loadDocPane()
const {deskQuery, docQuery, listQuery, schemasQuery} = await import('./data.ts')
const {meQuery} = await import('./session.ts')
const {forgetEdits} = await import('./edits.ts')
const {createRoot} = await import('react-dom/client')

const schema: Schema = {name: 'post', title: 'Post', groups: [{name: 'main', title: 'Main'}, {name: 'seo', title: 'SEO'}], fields: [
  {name: 'title', title: 'Title', type: 'string', group: 'main'},
  {name: 'metaTitle', title: 'Meta title', type: 'string', group: 'seo'},
]}
const post = (id: string): Doc => ({_id: id, _publishedId: id, _type: 'post', _rev: 'r1', _draft: false, _hasPublished: true, _updatedAt: '', title: id, metaTitle: id})
// Panes 3 to 11, between the first document (pane 2) and the last (pane 12).
const between = Array.from({length: 9}, (_, i) => `ref-${String.fromCharCode(97 + i)}`)
const deep = (first: string, last?: string) => `post;${[first, ...between, ...(last ? [last] : [])].join(';')}`
const LIMIT = {timeout: 20_000}

async function structure(splat: string) {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  const docs = ['post-1', 'post-11', 'post-5', ...between].map(post)
  qc.setQueryData(schemasQuery.queryKey, [schema])
  qc.setQueryData(deskQuery.queryKey, null)
  qc.setQueryData(meQuery.queryKey, {canWrite: true, canPublish: true, signIn: 'shared'} as never)
  qc.setQueryData(listQuery('post').queryKey, {docs, hasMore: false} as never)
  for (const d of docs) {
    qc.setQueryData(docQuery('post', d._publishedId).queryKey, d)
    qc.setQueryData(['schedule', d._publishedId], {supported: false, schedule: null})
  }
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: [panesPath(parsePanes(splat))]})})
  await router.load()
  const holder = win.document.createElement('div')
  win.document.body.append(holder)
  const root = createRoot(holder as unknown as Element)
  const go = (to: string) => act(async () => {
    root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, h(Structure, {panes: parsePanes(to), widthHint: 1400}))))
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
  await go(splat)
  return {
    go,
    /** The place of every pane and strip on the page, left to right. */
    places: () => [...holder.querySelectorAll('.panes > [data-pane-index]')].map((el) => Number(el.getAttribute('data-pane-index'))),
    pane: (index: number) => holder.querySelector(`.panes > [data-pane-index="${index}"]`)!,
    group: () => holder.querySelector<InstanceType<typeof win.HTMLSelectElement>>('.group-select select')!,
    done: async () => { await act(async () => root.unmount()); holder.remove(); forgetEdits(); qc.clear() },
  }
}

test("a document picked in the list opens fresh, not in the pane of the document that was ten references deep", LIMIT, async () => {
  const s = await structure(deep('post-5', 'post-1'))
  try {
    await act(async () => {
      s.group().value = 'seo'
      s.group().dispatchEvent(new win.Event('change', {bubbles: true}))
    })
    assert.equal(s.group().value, 'seo', 'post-1 shows its SEO fields')
    await s.go('post;post-11')
    assert.equal(s.group().value, '', 'post-11 opens on all its fields')
  } finally {
    await s.done()
  }
})

test('with both open, going back to another document leaves none of the old panes on the page', LIMIT, async () => {
  const s = await structure(deep('post-11', 'post-1'))
  try {
    await s.go('post;post-5')
    assert.deepEqual(s.places(), [0, 1, 2])
  } finally {
    await s.done()
  }
})

test('the last document takes the focus as it opens, also with the other one open', LIMIT, async () => {
  const s = await structure(deep('post-11'))
  try {
    await s.go(deep('post-11', 'post-1'))
    assert.ok(s.pane(12).querySelector('.doc-form')?.contains(win.document.activeElement), 'the focus is in its form')
  } finally {
    await s.done()
  }
})

test('the same document in the same place keeps its pane, whatever opens or closes after it', LIMIT, async () => {
  const s = await structure('post;post-11')
  try {
    const pane = s.pane(2)
    await act(async () => {
      s.group().value = 'seo'
      s.group().dispatchEvent(new win.Event('change', {bubbles: true}))
    })
    await s.go('post;post-11,path=metaTitle')
    assert.equal(s.pane(2), pane, 'a field in the URL')
    assert.equal(s.group().value, 'seo')
    await s.go('post;post-11|,')
    assert.equal(s.pane(2), pane, 'a split beside it')
    await s.go('post;post-11')
    assert.equal(s.pane(2), pane, 'the split closed')
    assert.equal(s.group().value, 'seo')
  } finally {
    await s.done()
  }
})
