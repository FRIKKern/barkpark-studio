import assert from 'node:assert/strict'
import {register} from 'node:module'
import {test} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import type {Doc, Schema} from './data.ts'
import type {LocaleData} from './i18n.tsx'

register('./tsx.hooks.mjs', import.meta.url)

test('a field-write refusal follows the Studio language while the pane stays open', async (t) => {
  const url = '/structure/post;locked-post'
  const win = new Window({url: `http://localhost${url}`})
  t.after(() => win.happyDOM.close())
  const offline = async () => { throw new Error('no network in this test') }
  class Quiet extends EventTarget { close() {} }
  const interval = globalThis.setInterval
  const globals = {
    window: win, document: win.document, location: win.location, CSS: win.CSS, MutationObserver: win.MutationObserver,
    addEventListener: win.addEventListener, removeEventListener: win.removeEventListener,
    getSelection: win.getSelection, matchMedia: win.matchMedia, requestAnimationFrame: win.requestAnimationFrame, cancelAnimationFrame: win.cancelAnimationFrame,
    EventSource: Quiet, BroadcastChannel: undefined, fetch: offline, IS_REACT_ACT_ENVIRONMENT: true,
    setInterval: (...args: Parameters<typeof interval>) => interval(...args).unref(),
  }
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
  }
  Object.defineProperty(win, 'EventSource', {value: Quiet})
  Object.defineProperty(win, 'fetch', {value: offline})

  const {NB} = await import('../i18n/nb.ts')
  const {DocumentPane} = await import('../components/DocumentPane.tsx')
  const {ToastHost} = await import('../components/Toasts.tsx')
  const {docQuery, schemasQuery} = await import('./data.ts')
  const {edit} = await import('./edits.ts')
  const {LocaleProvider} = await import('./i18n.tsx')
  const {scheduleQuery} = await import('./schedules.ts')
  const {meQuery} = await import('./session.ts')
  const {createRoot} = await import('react-dom/client')

  const schema: Schema = {name: 'post', title: 'Post', fields: [{name: 'title', title: 'Title', type: 'string', readOnly: true}]}
  const doc: Doc = {_id: 'drafts.locked-post', _publishedId: 'locked-post', _type: 'post', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-01-01T00:00:00Z', title: 'Original'}
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [schema])
  qc.setQueryData(docQuery('post', doc._publishedId).queryKey, doc)
  qc.setQueryData(meQuery.queryKey, {canWrite: true, canPublish: true, signIn: 'shared'} as never)
  qc.setQueryData(scheduleQuery(doc._publishedId, 'post').queryKey, {supported: false, schedule: null})
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: [url]})})
  await router.load()
  const box = win.document.createElement('div')
  win.document.body.append(box)
  const root = createRoot(box as unknown as Element)
  const render = (data: LocaleData) => act(async () => root.render(
    h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never,
      h(LocaleProvider, {data, children: [
        h(DocumentPane, {key: 'pane', panes: [{kind: 'doc', type: 'post', id: doc._publishedId}], index: 0, split: false, closeHref: '/structure/post', header: 'Post', closeIcon: null}),
        h(ToastHost, {key: 'toasts'}),
      ]}))),
  ))
  const refusal = () => box.querySelector('.toast[data-tone="caution"] strong')?.textContent
  const attempt = () => act(async () => {
    assert.equal(edit(qc, doc, 'title', 'Attempted edit'), false)
    assert.equal(qc.getQueryData<Doc>(docQuery('post', doc._publishedId).queryKey)?.title, 'Original')
  })
  try {
    await render({locale: 'en'})
    const field = box.querySelector('[id="title"]')
    assert.ok(field)
    await attempt()
    assert.equal(refusal(), '“Title” is read-only for you: the change was not saved.')

    await render({locale: 'nb-NO', strings: NB})
    assert.equal(box.querySelector('[id="title"]'), field, 'the same pane stays mounted')
    const norwegian = '«Title» er skrivebeskyttet for deg: endringen ble ikke lagret.'
    assert.equal(refusal(), norwegian, 'the visible refusal follows the new language')
    await attempt()
    assert.equal(refusal(), norwegian, 'a new refusal also uses the current language')
  } finally {
    await act(async () => {
      box.querySelector('.toast-close')?.dispatchEvent(new win.MouseEvent('click', {bubbles: true}))
    })
    await act(async () => root.unmount())
    qc.clear()
  }
})
