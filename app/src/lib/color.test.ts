import {test} from 'node:test'
import assert from 'node:assert/strict'
import {colorList, isColorObject, normaliseHex, readHex} from './color.ts'
import fields from '../i18n/nb/fields.ts'

test('typed or pasted text: shorthand, upper case and a missing # all give #rrggbb', () => {
  assert.equal(normaliseHex('FF6347'), '#ff6347')
  assert.equal(normaliseHex('#FF6347'), '#ff6347')
  assert.equal(normaliseHex(' #fff '), '#ffffff')
  assert.equal(normaliseHex('A1c'), '#aa11cc')
})

test('garbage is not a colour', () => {
  for (const text of ['', '#', 'red', '#ff00', '#ff00000', 'gggggg', '##fff', 'rgb(0,0,0)']) assert.equal(normaliseHex(text), null, text)
})

test('stored values: a hex string in any form, or Sanity color-input object read by its hex', () => {
  assert.equal(readHex('#2f3f9e'), '#2f3f9e')
  assert.equal(readHex('#FFF'), '#ffffff')
  assert.equal(readHex('ff0000'), '#ff0000')
  assert.equal(readHex({_type: 'color', hex: '#E8783F', alpha: 1}), '#e8783f')
  assert.equal(readHex({hex: 'nope'}), null)
  for (const v of [undefined, null, 12, [], {}, 'No color']) assert.equal(readHex(v), null)
  assert.equal(isColorObject({hex: '#000000', alpha: 0.5}), true)
  assert.equal(isColorObject('#000000'), false)
})

test('options.colorList: hex strings or {hex}, normalised, unreadable and repeated entries dropped', () => {
  assert.deepEqual(colorList({colorList: ['#FF6347', {hex: '#fff'}, 'blue', {title: 'x'}, 'ff6347', null]}), ['#ff6347', '#ffffff'])
  assert.deepEqual(colorList({}), [])
  assert.deepEqual(colorList(undefined), [])
  assert.deepEqual(colorList({colorList: 'red'}), [])
})

test('the colour field speaks bokmål', () => {
  const nb = fields as Record<string, string>
  for (const key of ['Hex', 'Not a hex colour', 'Preset colours', 'Stored with its opacity, read-only here']) assert.ok(nb[key], key)
})
