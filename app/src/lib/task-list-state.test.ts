import {test} from 'node:test'
import assert from 'node:assert/strict'
import {listState} from './task-list-state.ts'

test('task list: the first read in flight is loading', () => {
  assert.equal(listState({isPending: true, isError: false, shown: 0}), 'loading')
})

test('task list: a failed read is an error (Retry), never the empty state', () => {
  assert.equal(listState({isPending: false, isError: true, shown: 0}), 'error')
  // A query can report both while it retries after a failure: still not empty.
  assert.equal(listState({isPending: true, isError: true, shown: 0}), 'error')
})

test('task list: rows an earlier read returned stay shown when a later read fails', () => {
  assert.equal(listState({isPending: false, isError: true, shown: 2}), 'list')
})

test('task list: a read with no tasks is empty, with tasks a list', () => {
  assert.equal(listState({isPending: false, isError: false, shown: 0}), 'empty')
  assert.equal(listState({isPending: false, isError: false, shown: 3}), 'list')
})
