import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Client, Server, leftover, playAt, simGate} from './table-sim.ts'
import {moveColumn} from './table-input.ts'

const table = (cells: string[][]) => ({_type: 'table', rows: cells.map((cells, i) => ({_type: 'tableRow', _key: `r${i}`, cells}))})

function movingTable(cells: string[][] | null) {
  const server = new Server(cells && table(cells))
  const ids = (width: number) => Array.from({length: width}, (_, i) => i)
  const typer = new Client('T', server.doc, [], ids)
  const mover = new Client('P', server.doc, [], ids)
  const deliver = (client: Client) => {
    const request = client.request!
    client.request = null
    client.answer = server.mutate(request.rev, request.set, request.unset)
  }
  const move = (from = 0, to?: number) => {
    mover.applyServer(server.doc)
    mover.render()
    mover.write(moveColumn(mover.view.t, from, to ?? mover.drawn!.columns - 1, () => 'unused'))
    mover.send()
    deliver(mover)
    assert.equal(mover.answer?.ok, true)
    typer.applyServer(server.doc)
  }
  return {server, typer, deliver, move}
}

test('the caret follows its column when a move renders before an in-flight row is refused', () => {
  const {server, typer, deliver, move} = movingTable([['a', 'b', 'c'], ['', '', '']])
  assert.ok(typer.click('r1', 0))
  for (const ch of 'typ') typer.key(ch)
  typer.render()
  typer.send()
  move()
  typer.render()
  // Keep typing while the row is still in the old order.
  typer.key('e')
  typer.render()
  deliver(typer)
  assert.equal(typer.answer?.ok, false)
  typer.onAnswer(server)
  typer.render()
  typer.key('d')
  typer.send()
  deliver(typer)
  assert.equal(typer.answer?.ok, true)
  typer.onAnswer(server)
  assert.deepEqual(server.doc.t.rows.map((r: {cells: string[]}) => r.cells), [['b', 'c', 'a'], ['', '', 'typed']])
  assert.equal(typer.caret?.column, 2)
  assert.deepEqual(typer.kept, [])
})

test('a move delivered before an earlier successful row save rebases the rest of that word', () => {
  const {server, typer, deliver, move} = movingTable([['a', 'b'], ['', '']])
  assert.ok(typer.click('r1', 0))
  for (const ch of 'typ') typer.key(ch)
  typer.render()
  typer.send()
  deliver(typer)
  assert.equal(typer.answer?.ok, true)
  move()
  typer.render()
  typer.key('e')
  typer.onAnswer(server)
  // The final key comes from the old input before the rebased grid is drawn again.
  typer.key('d')
  typer.render()
  typer.send()
  deliver(typer)
  assert.equal(typer.answer?.ok, true)
  typer.onAnswer(server)
  assert.deepEqual(server.doc.t.rows.map((r: {cells: string[]}) => r.cells), [['b', 'a'], ['', 'typed']])
  assert.equal(typer.caret?.column, 1)
  assert.deepEqual(typer.kept, [])
})

const threeColumns = [['a', 'b', 'c'], ['', '', '']]
const movedTable = () => table([['c', 'a', 'b'], ['', '', '']])

for (const {name, start, write, from, to, expected} of [
  {
    name: 'moving a column',
    start: threeColumns,
    write: (client: Client) => client.write(moveColumn(client.view.t, 2, 0, () => 'unused')),
    from: 0,
    to: 2,
    expected: [['a', 'b', 'c'], ['', '', 'hello']],
  },
  {
    name: 'inserting a column',
    start: [['a', 'b'], ['', '']],
    write: (client: Client) => client.press({kind: 'inscol', at: 0}),
    from: 2,
    to: 0,
    expected: [['b', '', 'a'], ['hello', '', '']],
  },
  ...[null, threeColumns].map((start) => ({
    name: start ? 'replacing a table' : 'creating a table',
    start,
    write: (client: Client) => client.write([['', movedTable()]]),
    from: 0,
    to: 2,
    expected: [['a', 'b', 'c'], ['', '', 'hello']],
  })),
]) {
  test(`after ${name}, typing follows a move that arrives before the save answer`, () => {
    const {server, typer, deliver, move} = movingTable(start)
    write(typer)
    typer.render()
    typer.send()
    deliver(typer)
    assert.equal(typer.answer?.ok, true)

    assert.ok(typer.click('r1', from))
    for (const ch of 'hello') typer.key(ch)
    move(from, to)

    typer.onAnswer(server)
    typer.send()
    deliver(typer)
    assert.equal(typer.answer?.ok, true)
    typer.onAnswer(server)
    assert.deepEqual(server.doc.t.rows.map((r: {cells: string[]}) => r.cells), expected)
    assert.deepEqual(typer.kept, [])
  })
}

for (const start of [['', '', ''], ['left', 'center', 'right']])
  test(`a late row save supplies column evidence for another pending row starting with ${JSON.stringify(start)}`, () => {
    const {server, typer, deliver, move} = movingTable([['a', 'b', 'c'], ['', '', ''], start])
    assert.ok(typer.click('r1', 0))
    for (const ch of 'typ') typer.key(ch)
    typer.send()
    deliver(typer)
    assert.equal(typer.answer?.ok, true)
    typer.render()
    assert.ok(typer.click('r2', 0))
    for (const ch of 'hello') typer.key(ch)
    move()
    typer.onAnswer(server)
    typer.send()
    deliver(typer)
    assert.equal(typer.answer?.ok, true)
    typer.onAnswer(server)
    assert.deepEqual(server.doc.t.rows.map((r: {cells: string[]}) => r.cells), [['b', 'c', 'a'], ['', '', 'typ'], [start[1], start[2], `${start[0]}hello`]])
    assert.deepEqual(typer.kept, [])
  })

// Review 7's seeds (lib/table-sim.ts simGate): 63018 (#136, a key from the old grid into the other
// editor's saved cell: LOST and DOUBLED on a7fc7a1c) and 96019 (#208, the other editor's first key
// left before my word).

test('two editors, a column or row changed while both type (review 7 seeds): rows even, both agree, every word whole in one cell or on its typer\'s card, every key in a cell, on the card or in the input', () => {
  simGate([63018, 96019], {'INSERT-LEFT-WRONG-SIDE': 0, LEFTOVER: 1, MISPLACED: 0})
})

test('a word\'s first keys left before another word, the whole word on its typer\'s card, read as LEFTOVER, not SPLIT', () => {
  // Seed 96019 #208: P's '<' saved, T typed '<U8>' after it as T saw it; P's '<Q8>' is whole on P's card.
  assert.equal(leftover('<<U8>', '<', [''], ['<Q8>', '<U8>'], ['<Q8>'], ['<<U8>']), true)
  // Seed 8806 #2854: the same after the cell's own text 'x' (P's 'x<Q' saved, T's '<U4>' after it).
  assert.equal(leftover('x<Q<U4>', 'x<Q', ['x'], ['<Q4>', '<U4>'], ['<Q4>'], ['x<Q<U4>']), true)
  // The cell is only the first keys (a column no one could tell): as before.
  assert.equal(leftover('x<', 'x<', ['x'], ['<T6>'], ['x<T6>'], ['x<']), true)
  // Keys of a word that is in the table too, or of no word on a card, or keys after a word: SPLIT.
  assert.equal(leftover('x<Q<U4>', 'x<Q', ['x'], ['<Q4>', '<U4>'], ['<Q4>'], ['x<Q<U4>', '<Q4>']), false)
  assert.equal(leftover('<Q<U4>', '<Q', [''], ['<Q4>', '<U4>'], [], ['<Q<U4>']), false)
  assert.equal(leftover('<U8>Q8>', 'Q8>', [''], ['<Q8>', '<U8>'], ['<Q8>'], ['<U8>Q8>']), false)
})

test('the caret in a removed column that reads like its neighbour does not follow into the neighbour, where the other editor saved a word', () => {
  // The random scenes never reach this (560,000 scenes the same with and without the rule): played by hand.
  const row = (k: string, cells: string[]) => ({_type: 'tableRow', _key: k, cells})
  const server = new Server({_type: 'table', rows: [row('r0', ['x', 'x']), row('r1', ['x', 'x'])]})
  const t = new Client('T', server.doc, [], () => [0, 1])
  const p = new Client('P', server.doc, [], () => [0])
  const save = (c: Client) => {
    c.send()
    const r = c.request!
    c.request = null
    c.answer = server.mutate(r.rev, r.set, r.unset)
    c.onAnswer(server)
  }
  assert.ok(t.click('r0', 1)) // T goes into column 1, types nothing yet
  p.press({kind: 'rmcol', at: 1})
  save(p)
  p.render()
  assert.ok(p.click('r0', 0))
  for (const ch of '<P>') p.key(ch)
  save(p)
  t.applyServer(JSON.parse(JSON.stringify(server.doc)))
  t.render()
  for (const ch of '<T>') t.key(ch)
  if (t.e.dirty.size) save(t)
  assert.deepEqual(server.doc.t.rows.map((r: {cells: string[]}) => r.cells), [['x<P>'], ['x']])
})

// Review 8: a word's first key typed after the live frame of a removal, before the drawing. My row
// reads alike whichever column went, another row says which: the key must not be dropped.
for (const [name, t0] of [['an empty row', [['a', 'b'], ['', '']]], ['an alike row', [['x', 'y'], ['x', 'x']]]] as const)
  test(`${name} under one that says which column went: the first key between the frame and the drawing is kept, the word whole in the table or on the card`, () => {
    const row = (k: string, cells: string[]) => ({_type: 'tableRow', _key: k, cells})
    const server = new Server({_type: 'table', rows: t0.map((cs, i) => row('r' + i, [...cs]))})
    const t = new Client('T', server.doc, [], () => [0, 1])
    const p = new Client('P', server.doc, [], () => [0, 1])
    const save = (c: Client) => {
      c.send()
      const r = c.request!
      c.request = null
      c.answer = server.mutate(r.rev, r.set, r.unset)
      c.onAnswer(server)
    }
    assert.ok(t.click('r1', 1))
    p.press({kind: 'rmcol', at: 0})
    save(p)
    t.applyServer(JSON.parse(JSON.stringify(server.doc))) // the live frame; T's grid not drawn again yet
    t.key('W')
    if (t.e.dirty.size) save(t)
    t.render()
    for (const ch of 'ORD') t.key(ch)
    if (t.e.dirty.size) save(t)
    t.render()
    const stored = server.doc.t.rows.map((r: {cells: string[]}) => r.cells).flat()
    assert.equal(stored.filter((c: string) => c.includes('WORD')).length + t.kept.filter((k) => k.text.includes('WORD')).length, 1, `stored ${JSON.stringify(stored)}, card ${JSON.stringify(t.kept)}`)
  })

test('seed 96019 #273, the one LEFTOVER the gate allows here: my saved first key stands in two cells after their removal, so my word goes whole to my card and the key stays in the cell; nothing lost or split', () => {
  // T typed 'x<' (saved) then 'T3>' in row 1, column 2 of an alike 2 x 3; P typed 'x<' in column 1 and
  // removed column 3. Both cells read 'x<': which is T's, nothing says (main's keep makes the same call).
  // Pinned by the random state the scene began with (index 273 of seed 96019 when it was found).
  const o = playAt(-2118523863, 273)
  assert.deepEqual(o.bad, [], o.name)
  assert.ok(o.soft.includes('LEFTOVER'), o.name)
  assert.deepEqual(o.kept, ['x<T3>'], o.name)
})

// Review of #1280: three scenes where a row the other editor typed on since the drawing read as a
// column moved, and my unsent word was stored one cell right with no card. Each is placed where it
// was meant or kept whole on the card, never put in another cell. Pinned by random state (seed #index when found).
for (const [found, state, i] of [['77540 #3142, an insert at the end', -383228784, 3142], ['8810 #1340, a removed column', 1486963451, 1340], ['23402 #2562, a removed column in an alike table', 886015404, 2562]] as const)
  test(`seed ${found}: my word is in its own cell or whole on my card, never in a neighbour`, () => {
    const o = playAt(state, i)
    assert.deepEqual(o.bad, [], o.name)
    assert.ok(!o.soft.includes('MISPLACED'), o.name)
    for (const k of o.kept ?? []) assert.match(k, /<T\d>$/, o.name)
  })
