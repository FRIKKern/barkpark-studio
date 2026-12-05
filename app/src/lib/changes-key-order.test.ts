import {test} from 'node:test'
import assert from 'node:assert/strict'
import {changedFields} from './changes.ts'

const schema = {name: 'post', title: 'Post', fields: [{name: 'slug', type: 'slug'}, {name: 'seo', type: 'composite'}]}
const published = {slug: {_type: 'slug', current: 'a'}, seo: {a: 1, b: 2}}

test('changedFields does not list a field whose object keys were only reordered', () => {
  const draft = {slug: {current: 'a', _type: 'slug'}, seo: {b: 2, a: 1}}
  assert.deepEqual(changedFields(schema, published, draft), [])
})
test('changedFields still lists a real change inside a reordered object', () => {
  const draft = {slug: {current: 'a', _type: 'slug'}, seo: {b: 3, a: 1}}
  assert.deepEqual(changedFields(schema, published, draft).map((c) => c.field.name), ['seo'])
})
