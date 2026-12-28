// Open the real row menu and confirmation, then redraw the same field as a live update would.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {getPath, setPath} from './paths.ts'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/structure/post'})
const globals = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = (win as unknown as Record<string, unknown>)[name]
}
const offline = async () => { throw new Error('no network in this test') }
for (const [name, value] of Object.entries({window: win, document: win.document, location: win.location, CSS: win.CSS, fetch: offline, BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
after(() => win.happyDOM.close())

const {EditPathContext} = await import('../components/Fields.tsx')
const {TableInput} = await import('../components/TableInput.tsx')
const {createRoot} = await import('react-dom/client')
const field = {name: 'table', type: 'composite', namedType: 'table'} as const
const row = (_key: string, text = _key) => ({_type: 'tableRow', _key, cells: [text]})
const table = (...rows: unknown[]) => ({_type: 'table', rows})
const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector) ?? assert.fail(`missing ${selector}`)
const click = (el: HTMLButtonElement) => act(async () => { el.focus(); el.click() })

async function mount(t: TestContext, initial: unknown, index = 0) {
  const pane = document.createElement('div')
  pane.className = 'pane doc'
  document.body.append(pane)
  const root = createRoot(pane)
  t.after(async () => { await act(async () => root.unmount()); pane.remove() })
  const writes: [string, unknown][] = []
  const edit = (path: string, value: unknown) => { writes.push([path, value]) }
  const draw = (value: unknown) => act(async () => {
    root.render(h(EditPathContext.Provider, {value: edit}, h(TableInput, {id: 'table', field, value, onChange: (v) => edit('table', v)})))
  })
  await draw(initial)
  await click(button(`[data-row-header="${index}"]`))
  const ask = async () => {
    const remove = button('.table-menu .menu-item.danger')
    assert.equal(remove.textContent?.trim(), 'Remove row')
    await click(remove)
    return button('.pane-confirm footer .danger')
  }
  const confirm = async () => {
    await click(button('.pane-confirm footer .danger'))
    assert.equal(document.querySelector('.pane-confirm'), null, 'the confirmation closed')
  }
  // The save queue can hold a newer document than the last one drawn.
  const apply = (held: unknown) => {
    assert.equal(writes.length, 1)
    const [path, next] = writes[0]!
    const doc = {table: held}
    return setPath(doc, path, typeof next === 'function' ? next(getPath(doc, path), doc) : next).table
  }
  return {ask, confirm, draw, writes, apply}
}

test('A is gone when confirmed — no write, even when B is the only row left', async (t) => {
  const page = await mount(t, table(row('A'), row('B')))
  await page.ask()
  await page.draw(table(row('B')))
  await page.confirm()
  assert.deepEqual(page.writes, [])
})

test('A moved to the end — only its keyed path is unset', async (t) => {
  const page = await mount(t, table(row('A'), row('B'), row('C')))
  await page.ask()
  await page.draw(table(row('B'), row('C'), row('A', 'edited')))
  await page.confirm()
  assert.deepEqual(page.writes, [['table.rows[_key=="A"]', undefined]])
})

test('a move while the row menu is open also keeps the original target', async (t) => {
  const page = await mount(t, table(row('A'), row('B')))
  await page.draw(table(row('B'), row('A')))
  await page.ask()
  await page.confirm()
  assert.deepEqual(page.writes, [['table.rows[_key=="A"]', undefined]])
})

test('ordinary removal unsets the chosen row once', async (t) => {
  const page = await mount(t, table(row('A'), row('B')), 1)
  await page.ask()
  await page.confirm()
  assert.deepEqual(page.writes, [['table.rows[_key=="B"]', undefined]])
})

test('the only row still asks to remove the table and clears it if it stays alone', async (t) => {
  const initial = table(row('A'))
  const page = await mount(t, initial)
  await page.ask()
  assert.equal(document.querySelector('.pane-confirm h2')?.textContent, 'Remove table')
  await page.confirm()
  assert.equal(page.apply(initial), undefined)
  assert.deepEqual(page.apply(table(row('A'), row('B'))), table(row('B')))
})

test('a row added during the last-row confirmation survives', async (t) => {
  const page = await mount(t, table(row('A')))
  await page.ask()
  await page.draw(table(row('B'), row('A')))
  await page.confirm()
  assert.deepEqual(page.writes, [['table.rows[_key=="A"]', undefined]])
})

test('a new keyless row in the same place with the same text is not the chosen row', async (t) => {
  const page = await mount(t, table({cells: ['same']}, {cells: ['same']}))
  await page.ask()
  await page.draw(table({cells: ['same']}))
  await page.confirm()
  assert.deepEqual(page.writes, [])
})

test('an unchanged import allows removal, but a newer rows array cannot lose its replacement', async (t) => {
  const initial = table({cells: ['A']}, {cells: ['B']})
  const page = await mount(t, initial)
  await page.ask()
  await page.confirm()
  const result = page.apply(initial) as {rows: {cells: string[]}[]}
  assert.deepEqual(result.rows.map((r) => r.cells), [['B']])
  const newer = table({cells: ['B']}, {cells: ['C']})
  assert.deepEqual(page.apply(newer), newer)
})
