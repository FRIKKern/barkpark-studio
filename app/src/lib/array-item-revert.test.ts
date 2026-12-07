import {test} from 'node:test'
import assert from 'node:assert/strict'
import {arrayDiff, revertItem} from './array-diff.ts'

const k = (key: string, t = key) => ({_key: key, t})
const keys = (items: {_key: string}[]) => items.map((x) => x._key)

test('review changes: reverting one array item undoes only its change', () => {
  const [before, after] = [[k('A'), k('B'), k('C')], [k('A'), k('C'), k('D')]]
  assert.deepEqual(keys(revertItem(before, after, 'D')), ['A', 'C'])
  assert.deepEqual(keys(revertItem(before, after, 'B')), ['A', 'B', 'C', 'D'])
  assert.deepEqual(keys(revertItem(before, [k('C'), k('A'), k('B')], 'C')), ['A', 'B', 'C'])
})

test('review changes: a reverted edited item gets its earlier content, in place', () => {
  const after = [k('A', 'new'), k('B'), k('E')]
  assert.deepEqual(revertItem([k('A'), k('B')], after, 'A'), [k('A'), k('B'), k('E')])
})

test('review changes: the key arrayDiff gives reverts a value item', () => {
  const [before, after] = [['one', 'two'], ['two', 'three']]
  const removed = arrayDiff(before, after).find((x) => x.kind === 'removed')!
  assert.deepEqual(revertItem(before, after, removed.key), ['one', 'two', 'three'])
})
