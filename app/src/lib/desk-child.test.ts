import assert from 'node:assert/strict'
import {test} from 'node:test'
import {listFilter, unsupportedOps, type DeskNode} from './desk.ts'

test("a child list over an array of references reads 'has': a category opens the posts that hold it", () => {
  const node: DeskNode = {id: 'posts-by-category', type: 'document_type_list', typeName: 'category', child: {typeName: 'post', field: 'categories', op: 'has'}}
  const filter = listFilter(node, 'cat-1')
  assert.deepEqual(filter, {categories: {has: 'cat-1'}})
  assert.deepEqual(unsupportedOps(filter), [])
})

test('a child list without op still reads eq on a single reference', () => {
  const node: DeskNode = {id: 'posts-by-author', type: 'document_type_list', typeName: 'author', child: {typeName: 'post', field: 'author'}}
  assert.deepEqual(listFilter(node, 'a1'), {author: {eq: 'a1'}})
})
