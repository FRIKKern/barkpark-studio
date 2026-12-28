// Compare versions shows the published version, read-only, beside the draft. A file dropped on or pasted
// into an image, a file or a list of images on the published side changes nothing, and the browser does
// not open it in place of the studio; on the draft side it lands as before. The real document pane with
// its comparison open, on the real save (offline: nothing is sent), mounted in happy-dom.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import type {Doc, Field, Schema} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
const query = new URLSearchParams({'structure[diffView]': 'version', 'structure[previousDocument]': 'post,p1', 'structure[nextDocument]': 'post,drafts.p1'})
const href = `/structure/post;p1?${query}`
const win = new Window({url: `http://localhost${href}`})
const globals = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = (win as unknown as Record<string, unknown>)[name]
}
class Quiet extends EventTarget { close() {} }
/** Uploads begun: each first asks the library whether it has the file, and here it has, as asset-new. */
let uploads = 0
const network = async (url: unknown) => {
  if (!String(url).startsWith('/api/media/by-sha1')) throw new Error('no network in this test')
  uploads++
  return {ok: true, json: async () => ({ref: 'asset-new'})}
}
for (const [name, value] of Object.entries({window: win, document: win.document, location: win.location, CSS: win.CSS, getSelection: win.getSelection, requestAnimationFrame: (frame: FrameRequestCallback) => win.setTimeout(() => frame(win.performance.now()), 16), cancelAnimationFrame: win.clearTimeout, EventSource: Quiet, fetch: network, Worker: undefined, BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
Object.defineProperty(globalThis.navigator, 'onLine', {configurable: true, value: false})
const interval = globalThis.setInterval
// The studio's page-wide clock should not keep the test process alive.
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval
after(() => win.happyDOM.close())

const {DocumentPane} = await import('../components/DocumentPane.tsx')
const {loadDocEditors} = await import('../components/DocEditors.tsx')
const {docQuery, publishedQuery, schemasQuery} = await import('./data.ts')
const {fileInfoQuery} = await import('./file-info.ts')
const {meQuery} = await import('./session.ts')
const {forgetEdits} = await import('./edits.ts')
const {createRoot} = await import('react-dom/client')
await loadDocEditors()

const picture: Field = {name: 'image', type: 'image'}
const schema: Schema = {name: 'post', title: 'Post', fields: [
  {name: 'cover', title: 'Cover', type: 'image'},
  {name: 'empty', title: 'Empty', type: 'image'},
  {name: 'seo', title: 'SEO', type: 'composite', fields: [{name: 'share', title: 'Share', type: 'image'}]},
  {name: 'paper', title: 'Paper', type: 'file'},
  {name: 'gallery', title: 'Gallery', type: 'arrayOf', of: picture},
]}
const OLD = {_type: 'reference', _ref: 'asset-old'}
const image = {_type: 'image', asset: OLD}
const draft: Doc = {
  _id: 'drafts.p1', _publishedId: 'p1', _type: 'post', _rev: 'r2', _draft: true, _hasPublished: true, _updatedAt: '',
  cover: image, seo: {share: image}, paper: {_type: 'file', asset: OLD}, gallery: [{_key: 'a', ...image}],
}
const published: Doc = {...draft, _id: 'p1', _rev: 'r1', _draft: false}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const settled = () => act(async () => { await pause(60) })

/** The pane with its comparison open. */
async function compare() {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [schema])
  qc.setQueryData(docQuery('post', 'p1').queryKey, draft)
  qc.setQueryData(publishedQuery('post', 'p1').queryKey, published)
  qc.setQueryData(meQuery.queryKey, {canWrite: true, canPublish: true, signIn: 'shared'} as never)
  for (const id of ['asset-old', 'asset-new']) qc.setQueryData(fileInfoQuery(id).queryKey, {id, name: id, width: 1400, size: 1, mimeType: 'image/jpeg', createdAt: ''})
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: [href]})})
  router.navigate = async () => {}
  await router.load()
  const box = win.document.createElement('div')
  win.document.body.append(box)
  const root = createRoot(box as unknown as Element)
  const pane = h(DocumentPane, {panes: [{kind: 'doc' as const, type: 'post', id: 'p1'}], index: 0, closeHref: '/structure/post', header: 'Post', closeIcon: null})
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, pane))))
  await settled()
  return {
    saved: () => qc.getQueryData<Doc>(docQuery('post', 'p1').queryKey)!,
    /** Where a file lands in the field at `id` on one side: its box, or the list. */
    target(side: 'published' | 'draft', id: string) {
      const shown = win.document.querySelector(`.compare-side[data-side="${side}"]`)
      assert.ok(shown, 'the comparison is open')
      const field = [...shown.querySelectorAll('[id]')].find((el) => el.id === id)
      const at = field?.closest('.array-drop') ?? field?.querySelector('.image-empty-box, .image-preview, .file-box')
      assert.ok(at, `${id} is drawn on the ${side} side`)
      return at
    },
    done: async () => { await act(async () => root.unmount()); box.remove(); forgetEdits(); qc.clear() },
  }
}
type Target = ReturnType<Awaited<ReturnType<typeof compare>>['target']>

/** A new picture dropped or pasted, as the browser sends it. `kept`: the browser was told not to open it. */
async function give(how: 'drop' | 'paste', at: Target) {
  const files = [new File(['a new picture'], 'new.jpg', {type: 'image/jpeg'})]
  const data = {types: ['Files'], files, items: [{kind: 'file', type: 'image/jpeg', getAsFile: () => files[0]}], dropEffect: 'copy'}
  const send = (name: string) => {
    const e = Object.assign(new win.Event(name, {bubbles: true, cancelable: true}), {[how === 'drop' ? 'dataTransfer' : 'clipboardData']: data})
    at.dispatchEvent(e)
    return e.defaultPrevented
  }
  let kept = false
  await act(async () => {
    kept = how === 'drop' ? [send('dragenter'), send('dragover'), send('drop')].slice(1).every(Boolean) : send('paste')
  })
  await settled()
  return {kept, dropEffect: data.dropEffect}
}

const LIMIT = {timeout: 20_000}
const LANDS: [id: string, how: 'drop' | 'paste', read: (doc: Doc) => unknown][] = [
  ['cover', 'drop', (doc) => (doc.cover as typeof image).asset._ref],
  ['cover', 'paste', (doc) => (doc.cover as typeof image).asset._ref],
  ['empty', 'drop', (doc) => (doc.empty as typeof image | undefined)?.asset._ref],
  ['empty', 'paste', (doc) => (doc.empty as typeof image | undefined)?.asset._ref],
  ['seo.share', 'drop', (doc) => (doc.seo as {share: typeof image}).share.asset._ref],
  ['paper', 'drop', (doc) => (doc.paper as typeof image).asset._ref],
  ['paper', 'paste', (doc) => (doc.paper as typeof image).asset._ref],
  ['gallery', 'drop', (doc) => (doc.gallery as (typeof image)[])[1]?.asset._ref],
]

for (const [id, how, read] of LANDS) {
  test(`published side, ${how} on ${id}: the draft stays as it was and nothing is uploaded`, LIMIT, async () => {
    const pane = await compare()
    try {
      const before = pane.saved()
      uploads = 0
      const {kept, dropEffect} = await give(how, pane.target('published', id))
      assert.deepEqual(pane.saved(), before, 'the draft is as it was')
      assert.equal(uploads, 0, 'nothing is uploaded')
      if (how === 'drop') {
        assert.ok(kept, 'the browser does not open the file')
        assert.equal(dropEffect, 'none', 'the pointer says it takes no file')
      }
    } finally {
      await pane.done()
    }
  })

  test(`draft side, ${how} on ${id}: the file lands as before`, LIMIT, async () => {
    const pane = await compare()
    try {
      const {kept, dropEffect} = await give(how, pane.target('draft', id))
      assert.equal(read(pane.saved()), 'asset-new')
      assert.ok(kept)
      assert.equal(dropEffect, 'copy')
    } finally {
      await pane.done()
    }
  })
}
