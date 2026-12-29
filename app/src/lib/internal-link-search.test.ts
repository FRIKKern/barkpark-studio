// Mount the toolbar and control when each canvas search answers.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/'})
after(() => win.happyDOM.close())
const g = globalThis as Record<string, unknown>
for (const k of Object.getOwnPropertyNames(win)) {
  if (!(k in g)) g[k] = (win as unknown as Record<string, unknown>)[k]
}
Object.assign(g, {
  window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true, BroadcastChannel: undefined,
  fetch: async () => { throw new Error('no network in this test') },
})
Object.defineProperty(win.HTMLElement.prototype, 'clientWidth', {get: () => 1400})
class Canvas extends win.HTMLElement {
  can() { return true }
  run() { return true }
}
win.customElements.define('bp-paper-canvas', Canvas as never)
const {BodyToolbar} = await import('../components/BodyToolbar.tsx')
const {createRoot} = await import('react-dom/client')

const hit = (title: string) => ({title, id: title.toLowerCase(), type: 'post'})
async function open(t: TestContext) {
  const client = new QueryClient({defaultOptions: {queries: {enabled: false, gcTime: Infinity}}})
  const host = {current: null as HTMLElement | null}
  const el = document.body.appendChild(document.createElement('div'))
  const root = createRoot(el)
  t.after(async () => { await act(async () => root.unmount()); client.clear() })
  const toolbar = h(BodyToolbar, {host, vocabulary: {annotations: [{name: 'internalLink'}]}})
  await act(async () => root.render(h(QueryClientProvider, {client}, h('div', {ref: host, className: 'body-canvas'}, h('bp-paper-canvas', {tabIndex: 0}, 'Two cups'), toolbar))))
  const canvas = el.querySelector<HTMLElement>('bp-paper-canvas')!
  const links: string[] = []
  const requests = new Map<string, {resolve: (hits: ReturnType<typeof hit>[]) => void; reject: (error: Error) => void}>()
  Object.assign(canvas, {
    wikilinkSource: (q: string) => new Promise((resolve, reject) => requests.set(q, {resolve, reject})),
    run: (_: string, args: {docId: string}) => (links.push(args.docId), true),
  })
  await act(async () => canvas.focus())
  win.getSelection()!.selectAllChildren(canvas as never)
  t.mock.timers.enable({apis: ['setTimeout']})
  await act(async () => el.querySelector<HTMLButtonElement>('[aria-label="Internal link"]')!.click())
  const box = el.querySelector<HTMLInputElement>('.body-doclink input')!
  const type = (text: string) => act(async () => {
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(box, text)
    box.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  })
  const wait = () => act(async () => { t.mock.timers.tick(150) })
  const answer = (q: string, ...titles: string[]) => act(async () => requests.get(q)!.resolve(titles.map(hit)))
  const enter = () => act(async () => void box.dispatchEvent(new win.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}) as unknown as Event))
  const row = () => el.querySelector<HTMLElement>('[role="option"]')
  const status = () => el.querySelector('.body-doclink [role="status"]')?.textContent
  const replace = async () => {
    await type('Birch')
    await wait()
    await answer('Birch', 'Birch')
    assert.equal(row()?.textContent, 'Birch')
    await type('Oak')
  }
  return {el, box, links, requests, type, wait, answer, enter, row, status, replace}
}

test('Enter cannot pick Birch during the delay or while Oak is in flight', async (t) => {
  const p = await open(t)
  await p.replace()
  await p.enter()
  assert.deepEqual(p.links, [])
  assert.equal(p.status(), 'Searching…')
  assert.equal(p.box.getAttribute('aria-busy'), 'true')
  assert.equal(p.box.hasAttribute('aria-activedescendant'), false)
  await p.wait()
  await p.enter()
  assert.deepEqual(p.links, [])
  assert.equal(p.status(), 'Searching…')
  assert.ok(document.activeElement === p.box)
  await p.answer('Oak', 'Oak')
  assert.equal(p.box.getAttribute('aria-busy'), 'false')
})

test('Enter picks Oak after its answer and the selected words survive', async (t) => {
  const p = await open(t)
  await p.replace()
  await p.wait()
  await p.answer('Oak', 'Oak')
  assert.equal(p.row()?.getAttribute('aria-selected'), 'true')
  assert.equal(win.getSelection()!.toString(), 'Two cups')
  await p.enter()
  assert.deepEqual(p.links, ['oak'])
})

test('typing back to Birch waits for the new Birch answer', async (t) => {
  const p = await open(t)
  await p.replace()
  await p.type('Birch')
  await p.enter()
  assert.deepEqual(p.links, [])
  assert.equal(p.status(), 'Searching…')
  await p.wait()
  await p.answer('Birch', 'Birches')
  await p.enter()
  assert.deepEqual(p.links, ['birches'])
})

test('a late Birch answer cannot replace Oak', async (t) => {
  const p = await open(t)
  await p.type('Birch')
  await p.wait()
  await p.type('Oak')
  await p.wait()
  await p.answer('Oak', 'Oak')
  await p.answer('Birch', 'Birch')
  assert.equal(p.row()?.textContent, 'Oak')
  await p.enter()
  assert.deepEqual(p.links, ['oak'])
})

test('a previous row stays visible but cannot be clicked until replaced', async (t) => {
  const p = await open(t)
  const press = () => act(async () => void p.row()!.dispatchEvent(new win.MouseEvent('mousedown', {bubbles: true, cancelable: true}) as unknown as Event))
  await p.replace()
  await press()
  assert.deepEqual(p.links, [])
  assert.equal(p.row()?.textContent, 'Birch')
  assert.equal(p.row()?.getAttribute('aria-disabled'), 'true')
  assert.equal(p.row()?.getAttribute('aria-selected'), 'false')
  assert.ok(document.activeElement === p.box)
  await p.wait()
  await p.answer('Oak', 'Oak')
  await press()
  assert.deepEqual(p.links, ['oak'])
})

for (const failed of [true, false]) {
  test(failed ? 'a failed search reports the error' : 'a completed search with no hits says so', async (t) => {
    const p = await open(t)
    await p.replace()
    await p.wait()
    if (failed) await act(async () => p.requests.get('Oak')!.reject(new Error('Offline')))
    else await p.answer('Oak')
    if (failed) assert.equal(p.el.querySelector('[role="alert"]')?.textContent, 'Could not search documents.')
    else assert.equal(p.status(), 'No results')
    assert.equal(p.row(), null)
    await p.enter()
    assert.deepEqual(p.links, [])
  })
}

test('the empty query still offers its own suggestions', async (t) => {
  const p = await open(t)
  assert.ok(!p.status())
  await p.wait()
  await p.answer('', 'Pine')
  await p.enter()
  assert.deepEqual(p.links, ['pine'])
})
