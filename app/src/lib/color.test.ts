import {test} from 'node:test'
import assert from 'node:assert/strict'
import {normaliseHex, readHex, swatchesOf} from './color.ts'

// The colour field reads what Sanity's color input stores and what an editor types or pastes.
test('typed text: shorthand, uppercase and a missing # all give #rrggbb', () => {
  assert.equal(normaliseHex('FF6347'), '#ff6347')
  assert.equal(normaliseHex('#FFF'), '#ffffff')
  assert.equal(normaliseHex(' #2f3F9e '), '#2f3f9e')
  assert.equal(normaliseHex('abc'), '#aabbcc')
})

test('garbage is unreadable', () => {
  for (const bad of ['', '#', 'ff', '#ffff', '#ggg000', 'red', '##fff', '#ff00001']) assert.equal(normaliseHex(bad), null, bad)
})

test('a stored value: a string, a Sanity {hex} object, or nothing readable', () => {
  assert.equal(readHex('#2f3f9e'), '#2f3f9e')
  assert.equal(readHex('ff0000'), '#ff0000')
  assert.equal(readHex({hex: '#FFF', alpha: 1}), '#ffffff')
  for (const none of [undefined, null, 12, {}, {hex: 3}, ['#fff'], 'nope']) assert.equal(readHex(none), undefined)
})

test('options.colorList entries: strings and {hex}, unreadable dropped, duplicates once', () => {
  assert.deepEqual(swatchesOf(['#F00', {hex: '00ff00'}, 'blue', {title: 'x'}, '#ff0000']), ['#ff0000', '#00ff00'])
  assert.deepEqual(swatchesOf(undefined), [])
  assert.deepEqual(swatchesOf({hex: '#fff'}), [])
})
