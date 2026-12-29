// "Create…" in a reference field closes the list of results. The list was drawn over the menu, so
// a click on "Post" landed on a result and linked the field to that document instead.
// The component itself, mounted in happy-dom (as enter-while-composing.test.ts). There is no layout
// here: these show that the list closes, not where a click lands. Keys and the single Create are as before.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import type {Doc, Schema} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/structure/post'})
const globals = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = (win as unknown as Record<string, unknown>)[name]
}
const offline = async () => { throw new Error('no network in this test') }
for (const [name, value] of Object.entries({window: win, document: win.document, location: win.location, localStorage: win.localStorage, fetch: offline, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
after(() => win.happyDOM.close())

const {RefSearch} = await import('../components/RefInput.tsx')
const {schemasQuery, textSearchQuery} = await import('./data.ts')
const {choicesFor} = await import('./templates.ts')
const {createRoot} = await import('react-dom/client')

const WORD = 'Ada'
const named = (name: string, title: string): Schema => ({name, title, fields: [{name: 'title', title: 'Title', type: 'string'}]})
const schemas = [named('person', 'Person'), named('place', 'Place')]
const ada: Doc = {_id: 'p1', _publishedId: 'p1', _type: 'person', _rev: 'r1', _draft: false, _hasPublished: true, _updatedAt: '', title: 'Ada Lovelace'}
const wait = (ms: number) => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))))

/** The search with `WORD` typed in it. `found`: its answer; none while the search is on its way. */
async function searched({types = ['person', 'place'], found}: {types?: string[]; found?: Doc[]}) {
  const did: string[] = []
  const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  client.setQueryData(schemasQuery.queryKey, schemas)
  const {queryKey} = textSearchQuery(WORD, types.map((type) => ({type, filter: {}})), '_score:desc', 50)
  if (found) client.setQueryData(queryKey, found)
  else void client.prefetchQuery({queryKey, queryFn: () => new Promise<Doc[]>(() => {})})
  const router = createRouter({routeTree: createRootRoute({}), history: createMemoryHistory({initialEntries: ['/start']})})
  await router.load()
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const ui = h(RefSearch, {id: 'ref', types, onPick: (id: string) => void did.push(`pick ${id}`), onCreate: (text: string, choice: {id: string}) => void did.push(`create ${choice.id} "${text}"`)})
  await act(async () => root.render(h(QueryClientProvider, {client}, h(RouterContextProvider, {router} as never, ui))))
  const box = host.querySelector<HTMLInputElement>('#ref')!
  await act(async () => {
    box.focus()
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(box, WORD)
    box.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  })
  await wait(200) // the search waits for a pause in the typing
  const list = () => host.querySelector('.popover.options')
  const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) ?? assert.fail(`no "${text}" button`)
  const mouse = (el: Element, name: string) => act(async () => void el.dispatchEvent(new win.MouseEvent(name, {bubbles: true, cancelable: true}) as unknown as Event))
  /** A mouse click as Chrome gives it: the button takes the focus on the way down. */
  const click = async (el: HTMLElement) => {
    await mouse(el, 'mousedown')
    await act(async () => el.focus())
    await act(async () => el.click())
  }
  const key = (name: string) => act(async () => void document.activeElement!.dispatchEvent(new win.KeyboardEvent('keydown', {key: name, bubbles: true, cancelable: true}) as unknown as Event))
  return {box, did, list, button, mouse, click, key, menu: () => host.querySelector('[role=menu]'), done: async () => { await act(async () => root.unmount()); host.remove(); client.clear() }}
}

for (const {shown, found, says} of [
  {shown: 'results', found: [ada], says: /Ada Lovelace/},
  {shown: '"No results"', found: [], says: /No results for/},
  {shown: '"Searching…"', found: undefined, says: /Searching…/},
]) {
  test(`Create… closes the list while it shows ${shown}, and the type picked is created`, async () => {
    const f = await searched({found})
    assert.match(f.list()?.textContent ?? '', says, 'the list is open')
    await act(async () => f.button('Create…').focus())
    assert.ok(f.list(), 'the focus on the button alone leaves the list open')
    await f.click(f.button('Create…'))
    assert.ok(f.menu(), 'the menu is open')
    assert.ok(f.list() === null, 'the list is closed, not drawn over the menu')
    await f.click(f.button('Place'))
    assert.deepEqual(f.did, [`create place "${WORD}"`])
    await f.done()
  })
}

test('Escape closes the menu, and the field shows its results again', async () => {
  const f = await searched({found: [ada]})
  await f.click(f.button('Create…'))
  await f.key('Escape')
  assert.ok(f.menu() === null, 'the menu is closed')
  await act(async () => f.box.focus())
  assert.match(f.list()?.textContent ?? '', /Ada Lovelace/)
  assert.deepEqual(f.did, [])
  await f.done()
})

test('a result is still picked with the mouse and with the keys', async () => {
  const f = await searched({found: [ada]})
  await f.mouse(f.list()!.querySelector('[role=option]')!, 'mousedown')
  await f.key('ArrowDown')
  await f.key('Enter')
  assert.deepEqual(f.did, ['pick p1', 'pick p1'])
  await f.done()
})

test('with one way to create there is no menu: the list stays, and Create creates', async () => {
  assert.equal(choicesFor(schemas, 'person').length, 1)
  const f = await searched({types: ['person'], found: [ada]})
  await act(async () => f.button('Create').focus())
  assert.ok(f.list(), 'the list is still open')
  await f.click(f.button('Create'))
  assert.deepEqual(f.did, [`create person "${WORD}"`])
  await f.done()
})
