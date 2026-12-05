import {test} from 'node:test'
import assert from 'node:assert/strict'
import {arrayDiff} from './array-diff.ts'

const marks = (d: {item: unknown; kind: string; changed?: true}[]) => d.map((x) => `${(x.item as {_key: string})._key}:${x.kind}${x.changed ? '+changed' : ''}`)

test('review changes: an array item edited in place is changed, not kept', () => {
  assert.deepEqual(marks(arrayDiff([{_key: 'a', t: 'x'}, {_key: 'b', t: 'y'}], [{_key: 'a', t: 'x2'}, {_key: 'b', t: 'y'}])), ['a:changed+changed', 'b:kept'])
})

test('review changes: a moved and edited item is marked moved and changed', () => {
  assert.deepEqual(marks(arrayDiff([{_key: 'a', t: 'x'}, {_key: 'b', t: 'y'}], [{_key: 'b', t: 'y'}, {_key: 'a', t: 'x2'}])), ['b:kept', 'a:moved+changed'])
})

test('review changes: an unchanged array, keys in another order inside items, gives no entries', () => {
  const items = [{_key: 'a', _ref: 'r1', _type: 'reference'}, {_key: 'b', t: {x: 1, y: 2}}]
  const same = [{_type: 'reference', _ref: 'r1', _key: 'a'}, {_key: 'b', t: {y: 2, x: 1}}]
  assert.deepEqual(arrayDiff(items, same).filter((x) => x.kind !== 'kept'), [])
})
