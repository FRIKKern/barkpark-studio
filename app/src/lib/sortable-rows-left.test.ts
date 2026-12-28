import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, useState} from 'react'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/'})
const g = globalThis as Record<string, unknown>
for (const k of Object.getOwnPropertyNames(win)) if (!(k in g)) g[k] = (win as unknown as Record<string, unknown>)[k]
Object.assign(g, {
  window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true,
  fetch: async () => { throw new Error('no network in this test') },
})
after(() => win.happyDOM.close())

const {SortableRows} = await import('../components/SortableRows.tsx')
const {createRoot} = await import('react-dom/client')

test('leaving a keyboard move restores the saved order and frees the next handle', async (t) => {
  const changes: string[][] = []
  function List() {
    const [items, setItems] = useState(['A', 'B', 'C'])
    return h(SortableRows<string>, {
      id: 'letters', items, blank: () => '', renderItem: (item) => h('span', {className: 'letter'}, item),
      onChange: (next) => { changes.push(next); setItems(next) },
    })
  }
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(async () => { await act(async () => root.unmount()) })
  const outside = document.body.appendChild(document.createElement('button'))
  await act(async () => root.render(h(List)))
  const order = () => [...document.querySelectorAll('.letter')].map((el) => el.textContent).join('')
  const [first, , third] = document.querySelectorAll<HTMLButtonElement>('.drag-handle')
  const press = async (key: string) => {
    await act(async () => {
      document.activeElement!.dispatchEvent(new win.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}) as unknown as Event)
    })
    await new Promise(requestAnimationFrame) // focus follows the moved row
  }
  const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 200)) })

  first.focus()
  await press(' ')
  await press('ArrowDown')
  assert.equal(order(), 'BAC')
  outside.focus()
  await settle()
  assert.equal(order(), 'ABC')
  assert.deepEqual(changes, [])
  assert.ok(document.activeElement === outside)

  third.focus()
  await press(' ')
  assert.equal(third.getAttribute('aria-pressed'), 'true')
  await press('ArrowUp')
  assert.equal(order(), 'ACB')
  await press('Escape')
  assert.equal(order(), 'ABC')
  assert.deepEqual(changes, [])

  first.focus()
  await press(' ')
  await press('ArrowDown')
  // A brief blur while focus follows the row must not cancel the move.
  first.blur()
  first.focus()
  await settle()
  assert.equal(order(), 'BAC')
  await press(' ')
  assert.deepEqual(changes, [['B', 'A', 'C']])
  assert.equal(order(), 'BAC')
})

// Hold the first row below the second. Give each render its own change handler so
// a drop through the old handler is visible even if it gets the new values.
async function drag<T>(t: TestContext, initial: T[], keyOf?: (item: T, index: number) => string | number) {
  const box = document.body.appendChild(document.createElement('div'))
  const root = createRoot(box)
  t.after(async () => { await act(async () => root.unmount()); box.remove() })
  const writes: {from: T[]; next: T[]}[] = []
  const draw = (items: T[], readOnly = false) => act(async () => {
    root.render(h(SortableRows<T>, {
      id: 'letters', items, keyOf, readOnly, blank: () => initial[0]!, renderItem: (item) => String(item),
      onChange: (next) => { writes.push({from: items, next}) },
    }))
  })
  await draw(initial)
  for (const row of box.querySelectorAll<HTMLElement>('.array-row')) {
    row.getBoundingClientRect = () => new win.DOMRect(0, Number(row.dataset.at) * 40, 100, 40)
  }
  const pointer = (type: string) => new win.PointerEvent(type, {button: 0, clientY: 70, bubbles: true, cancelable: true})
  const send = (type: string) => act(async () => void win.dispatchEvent(pointer(type)))
  await act(async () => void box.querySelector('.drag-handle')!.dispatchEvent(pointer('pointerdown') as unknown as Event))
  await send('pointermove')
  assert.equal(box.querySelector('.array-row[data-moving]')?.getAttribute('data-at'), '1')
  return {draw, writes, send, close: () => act(async () => root.render(null))}
}

test('dropping A after B keeps the edit to C shown during the drag', async (t) => {
  const outside = document.body.appendChild(document.createElement('button'))
  t.after(() => outside.remove())
  outside.focus()
  const d = await drag(t, ['A', 'B', 'C'])
  const edited = ['A', 'B', 'C new']
  await d.draw(edited)
  await d.send('pointerup')
  assert.deepEqual(d.writes, [{from: edited, next: ['B', 'A', 'C new']}])
  assert.equal(document.activeElement, outside)
})

test('a plain pointer drag writes the move once', async (t) => {
  const initial = ['A', 'B', 'C']
  const d = await drag(t, initial)
  await d.send('pointerup')
  await d.send('pointerup')
  assert.deepEqual(d.writes, [{from: initial, next: ['B', 'A', 'C']}])
})

test('an edited row with the same key moves with its new text', async (t) => {
  const a = {_key: 'a', text: 'A'}
  const b = {_key: 'b', text: 'B'}
  const d = await drag(t, [a, b], (item) => item._key)
  const edited = {...a, text: 'A new'}
  await d.draw([edited, b])
  await d.send('pointerup')
  assert.deepEqual(d.writes, [{from: [edited, b], next: [b, edited]}])
})

for (const [reason, items] of [
  ['removed', ['B', 'C']], ['replaced', ['X', 'B', 'C']], ['reordered', ['A', 'C', 'B']],
  ['inserted', ['X', 'A', 'B', 'C']], ['cleared', []], ['made ambiguous', ['A', 'B', 'A']],
] as const) {
  test(`a drop writes nothing when rows were ${reason}`, async (t) => {
    const d = await drag(t, ['A', 'B', 'C'])
    await d.draw([...items])
    await d.send('pointerup')
    assert.deepEqual(d.writes, [])
  })
}

test('undoing a removal does not revive the old drag', async (t) => {
  const initial = ['A', 'B', 'C']
  const d = await drag(t, initial)
  await d.draw(['B', 'C'])
  await d.draw(initial)
  await d.send('pointerup')
  assert.deepEqual(d.writes, [])
})

for (const reason of ['closed', 'read-only', 'cancelled']) {
  test(`a late pointerup writes nothing after the drag is ${reason}`, async (t) => {
    const initial = ['A', 'B', 'C']
    const d = await drag(t, initial)
    if (reason === 'closed') await d.close()
    else if (reason === 'read-only') await d.draw(initial, true)
    else await d.send('pointercancel')
    await d.send('pointerup')
    assert.deepEqual(d.writes, [])
  })
}
