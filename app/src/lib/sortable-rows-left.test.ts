import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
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
