import {test} from 'node:test'
import assert from 'node:assert/strict'
import {referrersOf} from './referrers.ts'

const ref = (from_doc_id: string, via_field = 'author', type = 'post', title = 'A post') => ({from_doc_id, type, title, via_field})

test('a draft and its published version are one referring document, under the published id', () => {
  assert.deepEqual(referrersOf([ref('drafts.p1'), ref('p1')], 'a1'), [ref('p1')])
})

test('two fields from one document give one row, keeping the first field', () => {
  assert.deepEqual(referrersOf([ref('p1', 'author'), ref('p1', 'reviewer')], 'a1'), [ref('p1', 'author')])
})

test('a document that links to itself, as draft or published, is dropped', () => {
  assert.deepEqual(referrersOf([ref('a1'), ref('drafts.a1'), ref('p1')], 'a1'), [ref('p1')])
  assert.deepEqual(referrersOf([ref('a1')], 'drafts.a1'), [])
})

test('the order of first appearance is kept', () => {
  const got = referrersOf([ref('p2'), ref('drafts.p1'), ref('p3'), ref('p2', 'body'), ref('p1')], 'a1')
  assert.deepEqual(got.map((r) => r.from_doc_id), ['p2', 'p1', 'p3'])
})

test('no references give no rows', () => {
  assert.deepEqual(referrersOf([], 'a1'), [])
})
