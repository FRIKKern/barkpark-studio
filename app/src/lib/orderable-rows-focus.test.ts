import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {spreadRanks} from './order-rank.ts'

register('./tsx.hooks.mjs', import.meta.url)
registerHooks({
  resolve(name, context, next) {
    if (name === '../lib/order-save' && context.parentURL?.endsWith('/components/OrderableRows.tsx')) {
      const source = 'export const saveRanks = async ({data}) => { globalThis.recordSave(data.writes); return {docs: [], waiting: []} }'
      return {url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true}
    }
    return next(name, context)
  },
})
const win = new Window({url: 'http://localhost/'})
const g = globalThis as Record<string, unknown>
for (const k of Object.getOwnPropertyNames(win)) if (!(k in g)) g[k] = (win as unknown as Record<string, unknown>)[k]
Object.assign(g, {
  window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true,
  fetch: async () => { throw new Error('no network in this test') },
})
after(() => win.happyDOM.close())

const {useOrderableRows} = await import('../components/OrderableRows.tsx')
const {createRoot} = await import('react-dom/client')

async function list(t: TestContext) {
  const saves: string[][] = []
  g.recordSave = (writes: {id: string}[]) => saves.push(writes.map((w) => w.id))
  const ranks = spreadRanks(3)
  const shown = ['A', 'B', 'C'].map((id, i) => ({
    _id: id, _publishedId: id, _type: 'letter', _draft: false, _rev: '1', _updatedAt: '', title: id, orderRank: ranks[i],
  }))
  function List() {
    const ord = useOrderableRows({on: true, type: 'letter', shown, direct: true})
    return h('div', {className: 'list-rows', onKeyDown: ord.onKey}, ord.rows.map((doc, i) =>
      h('div', {key: doc._publishedId, ...ord.rowProps(doc, i)}, ord.handle(doc, i))))
  }
  const client = new QueryClient({defaultOptions: {queries: {enabled: false, gcTime: Infinity}}})
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  await act(async () => root.render(h(QueryClientProvider, {client}, h(List))))
  const order = () => [...host.querySelectorAll<HTMLElement>('[data-order-id]')].map((row) => row.dataset.orderId).join('')
  const [a, b, c] = host.querySelectorAll<HTMLButtonElement>('.order-handle')
  const moveA = async () => {
    a.focus()
    await press(' ')
    await press('ArrowDown')
    assert.equal(order(), 'BAC')
  }
  return {a, b, c, order, saves, moveA}
}

const keyDown = (key: string) => {
  document.activeElement!.dispatchEvent(new win.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}) as unknown as Event)
}
const press = async (key: string) => {
  await act(async () => keyDown(key))
  await new Promise(requestAnimationFrame)
}
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 200)) })
const pointer = (target: EventTarget, type: string) => act(async () => {
  target.dispatchEvent(new win.PointerEvent(type, {button: 0, bubbles: true, cancelable: true}) as unknown as Event)
})

test('Space on C after clicking its handle picks up C without saving A', async (t) => {
  const {moveA, c, order, saves} = await list(t)
  await moveA()
  await pointer(c, 'pointerdown')
  act(() => c.focus())
  await pointer(c, 'pointerup')
  await press(' ') // before the delayed blur check
  assert.deepEqual(saves, [])
  assert.equal(order(), 'ABC')
  assert.equal(c.getAttribute('aria-pressed'), 'true')
  await settle()
  await press('ArrowUp')
  assert.equal(order(), 'ACB')
  await press('Enter')
  assert.deepEqual(saves, [['C']])
})

test('clicking another handle also works when the browser gives buttons no focus', async (t) => {
  const {moveA, c, order, saves} = await list(t)
  await moveA()
  await pointer(c, 'pointerdown')
  await pointer(c, 'pointerup')
  assert.ok(document.activeElement === c)
  assert.equal(order(), 'ABC')
  assert.deepEqual(saves, [])
})

test('focus alone on a displaced handle puts A back and leaves that handle ready', async (t) => {
  const {moveA, a, b, order, saves} = await list(t)
  await moveA()
  act(() => b.focus())
  await settle()
  assert.equal(order(), 'ABC')
  assert.ok(document.activeElement === b)
  assert.equal(a.getAttribute('aria-pressed'), 'false')
  await press('Enter')
  await press('ArrowUp')
  assert.equal(order(), 'BAC')
  await press(' ')
  assert.deepEqual(saves, [['B']])
})

test('a pending animation frame cannot take focus back from C', async (t) => {
  const {a, c, order, saves} = await list(t)
  a.focus()
  await press(' ')
  act(() => keyDown('ArrowDown'))
  assert.equal(order(), 'BAC')
  act(() => c.focus())
  await new Promise(requestAnimationFrame)
  assert.ok(document.activeElement === c)
  assert.equal(order(), 'ABC')
  assert.deepEqual(saves, [])
})

test('an order handle in another list does not keep A lifted', async (t) => {
  const {moveA, order, saves} = await list(t)
  const outside = document.body.appendChild(document.createElement('button'))
  outside.className = 'order-handle'
  t.after(() => outside.remove())
  await moveA()
  outside.focus()
  await settle()
  assert.equal(order(), 'ABC')
  assert.ok(document.activeElement === outside)
  assert.deepEqual(saves, [])
})

test('focus can follow the same row through a brief blur and drop it once', async (t) => {
  const {moveA, a, order, saves} = await list(t)
  await moveA()
  a.blur()
  a.focus()
  await settle()
  assert.equal(order(), 'BAC')
  assert.equal(a.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(saves, [])
  await press(' ')
  assert.deepEqual(saves, [['A']])
})

test('a pointer drag to the top still saves on release', async (t) => {
  const {c, order, saves} = await list(t)
  await pointer(c, 'pointerdown')
  await pointer(window, 'pointermove') // clientY 0, no row midpoint is above it in happy-dom
  assert.equal(order(), 'CAB')
  assert.deepEqual(saves, [])
  await pointer(window, 'pointerup')
  assert.deepEqual(saves, [['C']])
})
