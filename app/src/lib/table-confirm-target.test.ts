// Open the real row menu and confirmation, then redraw the same field as a live update would.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient} from '@tanstack/react-query'
import type {Doc} from './data.ts'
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

Object.defineProperty(navigator, 'onLine', {configurable: true, value: false})
const {edit, forgetEdits, hasUnsaved, saveStateOf, undo} = await import('./edits.ts')
const {ToastHost} = await import('../components/Toasts.tsx')
const {EditPathContext} = await import('../components/Fields.tsx')
const {TableInput} = await import('../components/TableInput.tsx')
const {createRoot} = await import('react-dom/client')
const field = {name: 'table', type: 'composite', namedType: 'table'} as const
const row = (_key: string, text = _key) => ({_type: 'tableRow', _key, cells: [text]})
const table = (...rows: unknown[]) => ({_type: 'table', rows})
const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector) ?? assert.fail(`missing ${selector}`)
const click = (el: HTMLButtonElement) => act(async () => { el.focus(); el.click() })

async function mount(t: TestContext, initial: unknown, index = 0, qc?: QueryClient) {
  const pane = document.createElement('div')
  pane.className = 'pane doc'
  document.body.append(pane)
  const root = createRoot(pane)
  t.after(async () => { await act(async () => root.unmount()); pane.remove() })
  const writes: [string, unknown][] = []
  const draw = (value: unknown) => act(async () => {
    const change = (path: string, next: unknown) => qc ? edit(qc, doc(value), path, next) : writes.push([path, next])
    root.render(h(EditPathContext.Provider, {value: change}, h(TableInput, {id: 'table', field, value, onChange: (v) => change('table', v)}), qc && h(ToastHost)))
  })
  await draw(initial)
  // The toast list outlives the previous host. Only this removal can satisfy a warning check.
  for (const close of document.querySelectorAll<HTMLButtonElement>('.toast-close')) await click(close)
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

const doc = (table: unknown): Doc => ({_id: 'post', _publishedId: 'post', _type: 'post', _rev: 'one', _updatedAt: '', _draft: true, table})

function queue(t: TestContext, structuralSharing = false) {
  const qc = new QueryClient({defaultOptions: {queries: {structuralSharing, gcTime: Infinity}}})
  t.after(async () => {
    for (const close of document.querySelectorAll<HTMLButtonElement>('.toast-close')) await click(close)
    forgetEdits()
    qc.clear()
  })
  const put = (value: unknown) => qc.setQueryData(['doc', 'post'], doc(value))
  const held = () => qc.getQueryData<Doc>(['doc', 'post'])!
  const cells = () => (getPath(held(), 'table.rows') as {cells: string[]}[]).map((r) => r.cells[0])
  return {qc, put, held, cells}
}

for (const shared of [false, true]) {
  test(`a second A in the queue: ${shared ? 'remove the original object' : 'refuse an ambiguous key'}`, async (t) => {
    const q = queue(t)
    const a = row('A')
    const page = await mount(t, table(row('X'), row('B'), a), 2, q.qc)
    await page.ask()
    await page.draw(table(row('B'), a))
    q.put(table(row('B'), row('A', 'copy'), shared ? a : row('A')))
    await page.confirm()
    assert.deepEqual(q.cells(), shared ? ['B', 'copy'] : ['B', 'copy', 'A'])
    if (!shared) {
      assert.equal(hasUnsaved(), false)
      assert.equal(undo(q.qc, 'post'), undefined)
      assert.match(document.querySelector('.toast strong')?.textContent ?? '', /row/i)
    }
  })
}

test('a repeated key in the original table still lets the editor remove the chosen object', async (t) => {
  const q = queue(t)
  const initial = table(row('A', 'keep'), row('A', 'remove'), row('B'))
  q.put(initial)
  const page = await mount(t, initial, 1, q.qc)
  await page.ask()
  await page.confirm()
  assert.deepEqual(q.cells(), ['keep', 'B'])
})

test('mixed keys: find the same keyless object in a newer rows array', async (t) => {
  const q = queue(t)
  const target = {cells: ['remove']}
  const page = await mount(t, table(target, row('B')), 0, q.qc)
  await page.ask()
  q.put(table(row('X'), target, row('B')))
  await page.confirm()
  assert.deepEqual(q.cells(), ['X', 'B'])
})

for (const [kind, initial] of Object.entries({
  last: table(row('A')), keyed: table(row('A'), row('B')), mixed: table({cells: ['A']}, row('B')),
})) {
  test(`gone in the queue: no save or undo (${kind})`, async (t) => {
    const q = queue(t)
    const page = await mount(t, initial, 0, q.qc)
    await page.ask()
    q.put(table(row('B')))
    const before = q.held()
    await page.confirm()
    assert.equal(saveStateOf('post'), 'saved')
    assert.equal(q.held(), before)
    assert.equal(undo(q.qc, 'post'), undefined)
  })
}

test('a missing row leaves the previous redo step intact', async (t) => {
  const q = queue(t)
  const page = await mount(t, table(row('A')), 0, q.qc)
  await page.ask()
  q.put(table(row('B')))
  edit(q.qc, q.held(), 'title', 'Gate')
  assert.equal(undo(q.qc, 'post'), 'title')
  await page.confirm()
  assert.equal(undo(q.qc, 'post', false), 'title')
  assert.equal(q.held().title, 'Gate')
})

test('emptying then refilling a table closes the old removal question', async (t) => {
  const page = await mount(t, table(row('A')))
  await page.ask()
  await page.draw(table())
  await page.draw(table(row('A', 'new')))
  assert.equal(document.querySelector('.pane-confirm'), null)
  assert.deepEqual(page.writes, [])
})

async function refused(q: ReturnType<typeof queue>, page: Awaited<ReturnType<typeof mount>>) {
  const before = q.held()
  await page.confirm()
  assert.equal(q.held(), before, 'the queued document is unchanged')
  assert.equal(saveStateOf('post'), 'saved')
  assert.equal(hasUnsaved(), false)
  assert.equal(undo(q.qc, 'post'), undefined)
  assert.equal(document.querySelector('.toast strong')?.textContent, 'The row could not be identified. Nothing was removed.')
}

const untyped = (...rows: unknown[]) => ({rows})
for (const make of [table, untyped]) {
  const kind = make === table ? 'typed' : 'untyped'
  for (const menu of [false, true]) {
    test(`${kind}: reusing a vanished key while the ${menu ? 'menu' : 'question'} is open`, async (t) => {
      const q = queue(t)
      const b = row('B')
      const page = await mount(t, make(row('X'), b, row('A')), 2, q.qc)
      if (!menu) await page.ask()
      await page.draw(make(b))
      const replacement = make(b, row('A', 'new'))
      await page.draw(replacement)
      q.put(replacement)
      if (menu) await page.ask()
      await refused(q, page)
    })
  }

  test(`${kind}: a duplicate seen on screen is the only A left in the queue`, async (t) => {
    const q = queue(t)
    const [b, a, copy] = [row('B'), row('A'), row('A', 'copy')]
    const page = await mount(t, make(b, row('X'), a), 2, q.qc)
    await page.ask()
    await page.draw(make(b, copy, a))
    q.put(make(b, copy))
    await refused(q, page)
  })
}

test('untyped: only the queue has a second A, remove the original object', async (t) => {
  const q = queue(t)
  const a = row('A')
  const page = await mount(t, untyped(row('X'), row('B'), a), 2, q.qc)
  await page.ask()
  await page.draw(untyped(row('B'), a))
  q.put(untyped(row('B'), row('A', 'copy'), a))
  await page.confirm()
  assert.deepEqual(q.cells(), ['B', 'copy'])
})

test('with structural sharing a duplicate stays ambiguous after the next redraw', async (t) => {
  const q = queue(t, true)
  q.put(table(row('B'), row('X'), row('A')))
  const page = await mount(t, q.held().table, 2, q.qc)
  await page.ask()
  q.put(table(row('B'), row('A', 'copy'), row('A')))
  await page.draw(q.held().table)
  q.put(table(row('B'), row('A', 'copy')))
  await page.draw(q.held().table)
  await refused(q, page)
})
