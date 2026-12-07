// "All fields" merges a select several types share: every type's options, each value once, first title kept.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Schema} from './data.ts'
import {allFields} from './search-filters.ts'

const post: Schema = {name: 'post', title: 'Post', fields: [{name: 'status', title: 'Status', type: 'select', options: {list: ['draft', 'live']}}]}
const page: Schema = {
  name: 'page',
  title: 'Page',
  fields: [{name: 'status', title: 'Status', type: 'select', options: {list: [{value: 'live', title: 'Online'}, 'archived']}}],
}

test('a status select on post and page offers draft, live and archived, each once', () => {
  const status = allFields([post, page]).find((f) => f.key === 'status:select')
  assert.deepEqual(status?.types, ['post', 'page'])
  assert.deepEqual(status?.options, [
    {value: 'draft', title: 'Draft'},
    {value: 'live', title: 'Live'},
    {value: 'archived', title: 'Archived'},
  ])
})
