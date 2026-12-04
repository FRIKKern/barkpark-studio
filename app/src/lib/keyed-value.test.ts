import {test} from 'node:test'
import assert from 'node:assert/strict'
import {keyedValue} from './template-resolve.ts'
import {newMemberItem} from './array-members.ts'
import {startedWith} from './today-start.ts'

test('keyedValue: an object in a list gets a fresh _key, a kept _key stays, a list of strings is left as is', () => {
  const v = keyedValue({links: [{title: 'x'}, {_key: 'k', title: 'y'}], tags: ['a']}, () => 'n1')
  assert.deepEqual(v, {links: [{title: 'x', _key: 'n1'}, {_key: 'k', title: 'y'}], tags: ['a']})
})

test('keyedValue: lists inside objects and inside list items are keyed too; a lone object is not', () => {
  let n = 0
  const v = keyedValue({meta: {rows: [{cells: [{t: 'a'}]}]}, seo: {title: 's'}}, () => `k${++n}`)
  assert.deepEqual(v, {meta: {rows: [{cells: [{t: 'a', _key: 'k1'}], _key: 'k2'}]}, seo: {title: 's'}})
})

test('keyedValue: a default key is 12 hex digits', () => {
  const [item] = keyedValue([{title: 'x'}]) as {_key: string}[]
  assert.match(item!._key, /^[0-9a-f]{12}$/)
})

test("a template's or the type's list of objects starts keyed; a copy (asIs) is left as it is", () => {
  const v = startedWith({schema: {a: [{x: 1}]}, local: {links: [{title: 'x'}]}, asIs: {copy: [{y: 2}]}}, 'Etc/UTC', new Date('2026-01-02T00:00:00Z')) as Record<string, {_key?: string}[]>
  assert.equal(typeof v.a![0]!._key, 'string')
  assert.equal(typeof v.links![0]!._key, 'string')
  assert.equal(v.copy![0]!._key, undefined)
})

test("a new array item's initial list of objects starts keyed", () => {
  const item = newMemberItem({name: 'card', type: 'composite', initialValue: {links: [{title: 'x'}]}}, 'k0') as {links: {_key?: string}[]}
  assert.equal(typeof item.links[0]!._key, 'string')
})
