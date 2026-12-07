import assert from 'node:assert/strict'
import {test} from 'node:test'
import {insertItems, pasteAt} from './array-paste.ts'
import {pasteAllowed} from './array-max.ts'

// An array item's Paste item before / after, and Cmd/Ctrl+V on a row: the copy goes in at that row.
const list = [{_key: 'a'}, {_key: 'b'}, {_key: 'c'}, {_key: 'd'}]
const copy = {_key: 'a2'}

test('Paste item after on item 2 puts a copy of item 1 third, not last', () => {
  assert.deepEqual(insertItems(list, [copy], pasteAt(1, true)).map((x) => (x as {_key: string})._key), ['a', 'b', 'a2', 'c', 'd'])
})

test('Paste item before goes in at the row; past the end or with no place, at the end; an empty array takes it', () => {
  assert.deepEqual(insertItems(list, [copy], pasteAt(0, false))[0], copy)
  assert.deepEqual(insertItems(list, [copy], pasteAt(3, true)).at(-1), copy, 'after the last row')
  assert.deepEqual(insertItems(list, [copy], 99).at(-1), copy)
  assert.deepEqual(insertItems(list, [copy]).at(-1), copy, 'Paste field appends, as before')
  assert.deepEqual(insertItems(undefined, [copy], pasteAt(0, true)), [copy])
  assert.deepEqual(insertItems(['x', 'y'], ['p', 'q'], 1), ['x', 'p', 'q', 'y'], 'several copied items go in together')
  assert.deepEqual(list.map((x) => x._key), ['a', 'b', 'c', 'd'], 'the array itself is left as it was')
})

test('a row paste at the max is refused like Paste field', () => {
  const field = {type: 'arrayOf', validation: [{max: 4}]}
  assert.equal(pasteAllowed(field, list, insertItems(list, [copy], pasteAt(1, true))), false)
  assert.equal(pasteAllowed({...field, validation: [{max: 5}]}, list, insertItems(list, [copy], pasteAt(1, true))), true)
})
