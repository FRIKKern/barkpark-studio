import {test} from 'node:test'
import assert from 'node:assert/strict'
import {keyedValue} from './template-resolve.ts'
import {newMemberItem} from './array-members.ts'
import {startedWith} from './today-start.ts'

// An initial value with a list of objects ({links: [{title: 'x'}]}) is keyed as Sanity keys
// it, so a new document or item opens on its form, not on the missing-keys card.
test('keyedValue: an object in a list gets a fresh _key, a kept one stays, a list of strings is as written', () => {
  const v = keyedValue({links: [{title: 'x'}, {_key: 'k', title: 'y'}], tags: ['a']}, () => 'n1')
  assert.deepEqual(v, {links: [{title: 'x', _key: 'n1'}, {_key: 'k', title: 'y'}], tags: ['a']})
})

test('keyedValue: at any depth; an object outside a list gets no _key', () => {
  let n = 0
  const v = keyedValue({meta: {rows: [{cells: [{t: 1}]}]}}, () => `k${++n}`)
  assert.deepEqual(v, {meta: {rows: [{cells: [{t: 1, _key: 'k1'}], _key: 'k2'}]}})
})

test('keyedValue: a made key is 12 hex digits; the value passed in is not changed', () => {
  const start = {links: [{title: 'x'}]}
  const v = keyedValue(start) as {links: {_key?: string}[]}
  assert.match(String(v.links[0]!._key), /^[0-9a-f]{12}$/)
  assert.deepEqual(start, {links: [{title: 'x'}]})
})

test("a new document's template and schema values are keyed; a copy (asIs) is as given", () => {
  const v = startedWith({schema: {a: [{x: 1}]}, local: {links: [{title: 'x'}]}, asIs: {c: [{y: 2}]}}, 'Etc/UTC', new Date(0))
  assert.equal(typeof (v.a as {_key?: string}[])[0]!._key, 'string')
  assert.equal(typeof (v.links as {_key?: string}[])[0]!._key, 'string')
  assert.deepEqual(v.c, [{y: 2}])
})

test("a new array item's starting values are keyed", () => {
  const item = newMemberItem({name: 'card', type: 'composite', initialValue: {links: [{title: 'x'}]}}, 'abc')
  assert.equal(item._key, 'abc')
  assert.equal(typeof (item.links as {_key?: string}[])[0]!._key, 'string')
})
