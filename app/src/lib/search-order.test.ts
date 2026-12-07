import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Schema} from './data'
import {compareBy, fitSort, orderExpr, orderingItems, parseOrder, sortKeys, typeOrderings, valueCompare} from './search-order.ts'

const post = {
  name: 'post',
  title: 'Post',
  fields: [],
  orderings: [
    {name: 'publishedDesc', title: 'Published', by: [{field: 'publishedAt', direction: 'desc'}]},
    {name: 'byCategory', title: 'Category', by: [{field: 'category', direction: 'asc'}, {field: 'rank', direction: 'desc'}]},
  ],
} as Schema
const author = {name: 'author', title: 'Author', fields: []} as Schema
const schemas = [post, author]
const cmp = valueCompare((a, b) => (a < b ? -1 : a > b ? 1 : 0))

test('orderingItems: with only Post picked the menu offers its orderings; two types or none, nothing', () => {
  assert.deepEqual(orderingItems(schemas, ['post']), [['ordering:publishedDesc', 'Published'], ['ordering:byCategory', 'Category']])
  assert.deepEqual(orderingItems(schemas, ['post', 'author']), [], 'two types picked')
  assert.deepEqual(orderingItems(schemas, []), [], 'all types')
  assert.deepEqual(orderingItems(schemas, ['author']), [], 'a type without orderings')
})

test('fitSort: a type ordering falls back to best once Post is no longer the one type picked', () => {
  assert.equal(fitSort('ordering:byCategory', schemas, ['post']), 'ordering:byCategory')
  assert.equal(fitSort('ordering:byCategory', schemas, ['post', 'author']), 'best')
  assert.equal(fitSort('ordering:byCategory', schemas, ['author']), 'best')
  assert.equal(fitSort('ordering:byCategory', schemas, []), 'best')
  assert.equal(fitSort('updatedDesc', schemas, []), 'updatedDesc', 'the fixed choices always hold')
})

test('sortKeys and orderExpr: an ordering keeps every key, the fixed choices one', () => {
  assert.equal(orderExpr(sortKeys('ordering:byCategory', typeOrderings(schemas, ['post']))), 'category:asc,rank:desc')
  assert.equal(orderExpr(sortKeys('createdDesc')), '_createdAt:desc')
  assert.equal(orderExpr(sortKeys('best')), '_createdAt:asc')
  assert.equal(orderExpr(sortKeys('ordering:gone', [])), '_createdAt:asc', 'an unknown ordering: best')
})

test('parseOrder reads a multi-key expression back (split on ":" alone broke it)', () => {
  assert.deepEqual(parseOrder('a:asc,b:desc'), [{field: 'a', direction: 'asc'}, {field: 'b', direction: 'desc'}])
  assert.deepEqual(parseOrder('_score:desc'), [{field: '_score', direction: 'desc'}])
  assert.deepEqual(parseOrder('title'), [{field: 'title', direction: 'asc'}])
})

test('compareBy: the next key decides only a tie; numbers by value; nested paths; missing values first', () => {
  const docs = [
    {_id: 'a', category: 'news', rank: 2},
    {_id: 'b', category: 'blog', rank: 1},
    {_id: 'c', category: 'news', rank: 10},
    {_id: 'd', category: 'blog', rank: 3},
  ]
  const ids = (keys: string) => [...docs].sort(compareBy(parseOrder(keys), cmp)).map((d) => d._id)
  assert.deepEqual(ids('category:asc,rank:desc'), ['d', 'b', 'c', 'a'])
  assert.deepEqual(ids('rank:asc'), ['b', 'a', 'd', 'c'], '10 after 3: by value, not as text')
  const nested = [{_id: 'x', author: {name: 'Zed'}}, {_id: 'y', author: {name: 'Ada'}}, {_id: 'z'}]
  assert.deepEqual(nested.sort(compareBy(parseOrder('author.name:asc'), cmp)).map((d) => d._id), ['z', 'y', 'x'])
})
