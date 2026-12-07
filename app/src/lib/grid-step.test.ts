import assert from 'node:assert/strict'
import {test} from 'node:test'
import {gridColumns, gridStep, gridStop, onGridKey} from './grid-step.ts'

// 10 tiles, 4 to a row:  0 1 2 3 / 4 5 6 7 / 8 9
test('gridStep: Left/Right move one tile, across rows, and stop at the ends', () => {
  assert.equal(gridStep(0, 10, 4, 'ArrowRight'), 1)
  assert.equal(gridStep(3, 10, 4, 'ArrowRight'), 4, 'the end of a row goes on to the next row')
  assert.equal(gridStep(9, 10, 4, 'ArrowRight'), 9, 'no wrap past the last tile')
  assert.equal(gridStep(4, 10, 4, 'ArrowLeft'), 3)
  assert.equal(gridStep(0, 10, 4, 'ArrowLeft'), 0, 'no wrap before the first tile')
})

test('gridStep: Up/Down move a row; the edges stay put; Down over the short last row lands on its last tile', () => {
  assert.equal(gridStep(1, 10, 4, 'ArrowDown'), 5)
  assert.equal(gridStep(5, 10, 4, 'ArrowDown'), 9)
  assert.equal(gridStep(6, 10, 4, 'ArrowDown'), 9, 'nothing under 6: the last tile')
  assert.equal(gridStep(9, 10, 4, 'ArrowDown'), 9, 'the last row stays')
  assert.equal(gridStep(9, 10, 4, 'ArrowUp'), 5)
  assert.equal(gridStep(2, 10, 4, 'ArrowUp'), 2, 'the first row stays')
  assert.equal(gridStep(2, 3, 1, 'ArrowUp'), 1, 'one column: Up is the tile before')
})

test('gridStep: Home/End jump to the ends; other keys, and an empty grid, are not taken', () => {
  assert.equal(gridStep(6, 10, 4, 'Home'), 0)
  assert.equal(gridStep(1, 10, 4, 'End'), 9)
  for (const key of ['Tab', 'Enter', ' ', 'Escape']) assert.equal(gridStep(1, 10, 4, key), undefined, key)
  assert.equal(gridStep(0, 0, 4, 'ArrowRight'), undefined)
  assert.equal(gridStep(1, 10, 0, 'ArrowDown'), 2, 'no columns read: one to a row')
})

test('gridColumns: the computed template counts its tracks', () => {
  assert.equal(gridColumns('150px 150px 150px'), 3)
  assert.equal(gridColumns(' 212.5px  212.5px '), 2)
  assert.equal(gridColumns('none'), 1)
  assert.equal(gridColumns(''), 1)
})

test('gridStop: only the current tile is a Tab stop; with none, the first; past the end, the last', () => {
  assert.deepEqual([0, 1, 2].map((i) => gridStop(i, 1, 3)), [-1, 0, -1])
  assert.deepEqual([0, 1, 2].map((i) => gridStop(i, -1, 3)), [0, -1, -1])
  assert.deepEqual([0, 1, 2].map((i) => gridStop(i, 7, 3)), [-1, -1, 0], 'a tile removed: the stop is still on the grid')
})

function grid(count: number, focused: number, template: string) {
  const log: string[] = []
  const tiles = Array.from({length: count}, (_, i) => ({focus: () => log.push(`focus ${i}`)}))
  let prevented = false
  // A stand-in for the grid: its tiles, the focused one, and its computed columns.
  const event = (key: string, mods: {shiftKey?: boolean; ctrlKey?: boolean} = {}) =>
    ({
      key,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      ...mods,
      currentTarget: {querySelectorAll: () => tiles, ownerDocument: {activeElement: tiles[focused], defaultView: {getComputedStyle: () => ({gridTemplateColumns: template})}}},
      preventDefault: () => (prevented = true),
    }) as unknown as Parameters<typeof onGridKey>[0]
  return {log, event, prevented: () => prevented}
}

test('onGridKey: ArrowDown focuses the tile a row below, by the columns the grid has now', () => {
  const g = grid(10, 1, '150px 150px 150px')
  onGridKey(g.event('ArrowDown'))
  assert.deepEqual(g.log, ['focus 4'])
  assert.equal(g.prevented(), true, 'the page does not scroll')
})

test('onGridKey: Tab, a modified arrow and focus outside the tiles are left alone', () => {
  for (const [key, mods] of [['Tab', {}], ['ArrowRight', {shiftKey: true}], ['End', {ctrlKey: true}]] as const) {
    const g = grid(5, 0, '1px 1px')
    onGridKey(g.event(key, mods))
    assert.deepEqual(g.log, [], key)
    assert.equal(g.prevented(), false, key)
  }
  const g = grid(5, 9, '1px 1px')
  onGridKey(g.event('ArrowRight'))
  assert.deepEqual(g.log, [])
})

test('onGridKey: an arrow at an edge is taken (no scroll) but focus stays', () => {
  const g = grid(4, 0, '1px 1px')
  onGridKey(g.event('ArrowUp'))
  assert.deepEqual(g.log, [])
  assert.equal(g.prevented(), true)
})
