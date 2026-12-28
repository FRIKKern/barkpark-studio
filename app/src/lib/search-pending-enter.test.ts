// Mount the real global search as in enter-while-composing.test.ts.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import type {Doc, Schema} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
const prefs = 'const no = async () => null; export {no as getPref, no as putPref, no as deletePref}; export const prefsOnServer = async () => false'
register(`data:text/javascript,${encodeURIComponent(`export const resolve = (name, context, next) => name.endsWith('/lib/prefs') ? {url: ${JSON.stringify(`data:text/javascript,${encodeURIComponent(prefs)}`)}, shortCircuit: true} : next(name, context)`)}`)
const win = new Window({url: 'http://localhost/structure/post'})
const globals = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = (win as unknown as Record<string, unknown>)[name]
}
const offline = async () => { throw new Error('no network in this test') }
for (const [name, value] of Object.entries({window: win, document: win.document, location: win.location, localStorage: win.localStorage, CSS: win.CSS, requestAnimationFrame: (frame: FrameRequestCallback) => win.setTimeout(() => frame(win.performance.now()), 16), cancelAnimationFrame: win.clearTimeout, BroadcastChannel: undefined, fetch: offline, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
after(() => win.happyDOM.close())

const {GlobalSearch} = await import('../components/Search.tsx')
const {loadSearchFilters} = await import('../components/Panels.tsx')
const {schemasQuery, searchQuery, textSearchQuery} = await import('./data.ts')
const {toRefFilter} = await import('./search-filters.ts')
const {createRoot} = await import('react-dom/client')
await loadSearchFilters()

const schema: Schema = {name: 'post', title: 'Post', fields: [{name: 'title', title: 'Title', type: 'string'}]}
const doc = (title: string): Doc => ({_id: title, _publishedId: title, _type: 'post', _rev: 'r1', _draft: false, _hasPublished: true, _updatedAt: '', title})
const wait = (ms: number) => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))))
const selected = () => document.querySelector('.search-results [aria-busy="false"] [aria-selected="true"]')?.getAttribute('href')
const type = (box: HTMLInputElement, text: string) => act(async () => {
  box.focus()
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')!.set!.call(box, text)
  box.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
})

async function pending(t: TestContext) {
  const client = new QueryClient({defaultOptions: {queries: {retry: false, gcTime: Infinity}}})
  const filter = toRefFilter(schema, [], new Map())!
  client.setQueryData(schemasQuery.queryKey, [schema])
  client.setQueryData(searchQuery('post', '', filter, '_createdAt:asc', 50).queryKey, [doc('Alfa'), doc('Beta')])

  // The dialog joins this in-flight query. Resolve it only when the test says so.
  const {queryKey} = textSearchQuery('Beta', [{type: 'post', filter}], '_score:desc', 50)
  let release!: (docs: Doc[]) => void
  const answer = client.prefetchQuery({queryKey, queryFn: () => new Promise<Doc[]>((resolve) => { release = resolve })})
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: client, scope: {current: null}}, history: createMemoryHistory({initialEntries: ['/start']})})
  await router.load()
  const visits: string[] = []
  router.navigate = async (to) => void visits.push(String(to.href))
  const el = document.createElement('div')
  document.body.append(el)
  const root = createRoot(el)
  t.after(async () => {
    await act(async () => root.unmount())
    el.remove()
    client.clear()
  })
  await act(async () => root.render(h(QueryClientProvider, {client}, h(RouterContextProvider, {router} as never, h(GlobalSearch)))))
  await act(async () => el.querySelector<HTMLElement>('.nav-search')!.click())
  const box = el.querySelector<HTMLInputElement>('.search-bar input')!
  const key = (key: string) => act(async () => void box.dispatchEvent(new win.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}) as unknown as Event))

  // Global search remembers the text and type when reopened.
  if (box.value) {
    await type(box, '')
    await wait(150)
  }
  const types = el.querySelector<HTMLButtonElement>('.search-filter-row .chip-btn')!
  if (!types.classList.contains('on')) {
    await act(async () => types.click())
    await act(async () => void el.querySelector('.command-item')!.dispatchEvent(new win.MouseEvent('mousedown', {bubbles: true, cancelable: true}) as unknown as Event))
    await act(async () => types.click())
  }
  assert.equal(selected(), '/structure/post;Alfa')
  await type(box, 'Beta')
  await wait(150)
  assert.ok(client.getQueryCache().find({queryKey})?.isActive(), 'the dialog is waiting for Beta')
  await key('Enter')
  assert.deepEqual(visits, [])
  const finish = () => act(async () => {
    release([doc('Beta')])
    await answer
    assert.equal(client.getQueryState(queryKey)?.status, 'success')
    await new Promise((resolve) => setTimeout(resolve, 0)) // flush React Query notifications
  })
  return {box, key, visits, finish}
}

for (const how of ['Clear', 'deleting the text']) {
  test(`${how} cancels a waiting Enter and leaves the type list ready for another Enter`, async (t) => {
    const {box, key, visits, finish} = await pending(t)
    if (how === 'Clear') {
      const clear = document.querySelector<HTMLButtonElement>('.search-bar [aria-label="Clear"]')!
      await act(async () => { clear.focus(); clear.click() })
    } else await type(box, '')
    assert.equal(box.value, '')
    assert.ok(document.activeElement === box)
    await wait(150) // past the 120 ms debounce, with Beta still outstanding
    assert.equal(selected(), '/structure/post;Alfa')
    await finish()
    assert.ok(document.querySelector('.search-dialog'))
    assert.deepEqual(visits, [])
    assert.equal(selected(), '/structure/post;Alfa')
    if (how !== 'Clear') await key('ArrowDown')
    await key('Enter')
    assert.deepEqual(visits, [how === 'Clear' ? '/structure/post;Alfa' : '/structure/post;Beta'])
    assert.equal(document.querySelector('.search-dialog'), null)
  })
}

test('without an edit, Enter opens the delayed text result once', async (t) => {
  const {visits, finish} = await pending(t)
  await finish()
  assert.deepEqual(visits, ['/structure/post;Beta'])
  assert.equal(document.querySelector('.search-dialog'), null)
})
