import assert from 'node:assert/strict'
import {test} from 'node:test'
import {onTabListKey, tabStep, tabStop} from './tablist.ts'

test('tabStep: Left/Right move one and wrap; Home/End jump to the ends', () => {
  assert.equal(tabStep(0, 2, 'ArrowRight'), 1, 'History → Review changes')
  assert.equal(tabStep(1, 2, 'ArrowRight'), 0, 'wraps from the last to the first')
  assert.equal(tabStep(0, 3, 'ArrowLeft'), 2, 'wraps from the first to the last')
  assert.equal(tabStep(2, 3, 'ArrowLeft'), 1)
  assert.equal(tabStep(1, 4, 'Home'), 0)
  assert.equal(tabStep(1, 4, 'End'), 3)
})

test('tabStep: other keys, and an empty row, are not taken', () => {
  assert.equal(tabStep(0, 3, 'Tab'), undefined, 'Tab leaves the row')
  assert.equal(tabStep(0, 3, 'ArrowDown'), undefined)
  assert.equal(tabStep(0, 3, 'Enter'), undefined)
  assert.equal(tabStep(0, 0, 'ArrowRight'), undefined)
})

test('tabStop: only the shown tab is a Tab stop; with none shown, the first', () => {
  assert.deepEqual([0, 1, 2].map((i) => tabStop(i, 1)), [-1, 0, -1])
  assert.deepEqual([0, 1, 2].map((i) => tabStop(i, -1)), [0, -1, -1])
})

function row(count: number, focused: number) {
  const log: string[] = []
  const tabs = Array.from({length: count}, (_, i) => ({focus: () => log.push(`focus ${i}`), click: () => log.push(`click ${i}`)}))
  let prevented = false
  // A stand-in for the row: its tabs, and the one that has focus.
  const event = (key: string, mods: {altKey?: boolean; metaKey?: boolean} = {}) =>
    ({
      key,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      ...mods,
      currentTarget: {querySelectorAll: () => tabs, ownerDocument: {activeElement: tabs[focused]}},
      preventDefault: () => (prevented = true),
    }) as unknown as Parameters<typeof onTabListKey>[0]
  return {log, event, prevented: () => prevented}
}

test('onTabListKey: ArrowRight on History focuses Review changes and shows it', () => {
  const r = row(2, 0)
  onTabListKey(r.event('ArrowRight'))
  assert.deepEqual(r.log, ['focus 1', 'click 1'])
  assert.equal(r.prevented(), true, 'the page does not scroll')
})

test('onTabListKey: Tab, a modified arrow and Home on the first tab do nothing', () => {
  for (const [key, mods] of [['Tab', {}], ['ArrowLeft', {altKey: true}], ['ArrowRight', {metaKey: true}]] as const) {
    const r = row(3, 1)
    onTabListKey(r.event(key, mods))
    assert.deepEqual(r.log, [], key)
    assert.equal(r.prevented(), false, key)
  }
  const r = row(3, 0)
  onTabListKey(r.event('Home'))
  assert.deepEqual(r.log, [], 'already on the first tab: no second click')
})

test('onTabListKey: focus outside the tabs is left alone', () => {
  const r = row(3, 5)
  onTabListKey(r.event('ArrowRight'))
  assert.deepEqual(r.log, [])
})
