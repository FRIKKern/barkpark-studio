import assert from 'node:assert/strict'
import {test} from 'node:test'
import {referrersOf} from './referrers.ts'

const link = (from_doc_id: string, via_field = 'author', type = 'post') => ({from_doc_id, type, title: from_doc_id, via_field})

test('referrersOf: a draft and its published version are one document, linking to the published id', () => {
  assert.deepEqual(referrersOf([link('drafts.post-1'), link('post-1')], 'author-ada'), [link('post-1')])
})

test('referrersOf: two fields from one document give one row, the first field kept', () => {
  assert.deepEqual(referrersOf([link('post-1', 'author'), link('post-1', 'reviewer')], 'author-ada'), [link('post-1', 'author')])
})

test('referrersOf: a self-link is dropped, from the draft too', () => {
  assert.deepEqual(referrersOf([link('author-ada', 'mentor', 'author'), link('drafts.author-ada', 'mentor', 'author'), link('post-2')], 'author-ada'), [link('post-2')])
  assert.deepEqual(referrersOf([link('author-ada', 'mentor', 'author')], 'drafts.author-ada'), [], 'a drafts id for self is the same document')
})

test('referrersOf: order is kept; nothing read yet gives none', () => {
  assert.deepEqual(referrersOf([link('post-3'), link('drafts.post-1'), link('post-2'), link('post-1')], 'author-ada').map((r) => r.from_doc_id), ['post-3', 'post-1', 'post-2'])
  assert.deepEqual(referrersOf(undefined, 'author-ada'), [])
  assert.deepEqual(referrersOf([], 'author-ada'), [])
})
