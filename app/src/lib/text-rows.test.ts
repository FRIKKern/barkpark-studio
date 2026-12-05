import {test} from 'node:test'
import assert from 'node:assert/strict'
import {textRows} from './text-rows.ts'

test('text rows: a text field without rows opens 10 lines high, as in Sanity', () => {
  assert.equal(textRows({type: 'text'}), 10)
})

test('text rows: a positive whole rows value is kept', () => {
  assert.equal(textRows({type: 'text', rows: 4}), 4)
  assert.equal(textRows({type: 'markdown', rows: 8}), 8)
})

test('text rows: rows that is not a positive whole number falls back', () => {
  assert.equal(textRows({type: 'text', rows: '4'}), 10)
  assert.equal(textRows({type: 'text', rows: 0}), 10)
  assert.equal(textRows({type: 'text', rows: -2}), 10)
  assert.equal(textRows({type: 'text', rows: 2.5}), 10)
})

test('text rows: markdown keeps its 5', () => {
  assert.equal(textRows({type: 'markdown'}), 5)
})
