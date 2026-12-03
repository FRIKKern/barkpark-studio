import {test} from 'node:test'
import assert from 'node:assert/strict'
import {historyView} from './history-state.ts'

test('history view: the first read in flight is loading', () => {
  assert.equal(historyView({isPending: true, error: null, entries: 0, fresh: false}), 'loading')
})

test('history view: rows from a warm cache read before the panel opened wait for the fresh read', () => {
  assert.equal(historyView({isPending: false, error: null, entries: 3, fresh: false}), 'loading')
})

test('history view: a failed read is an error (Retry), also over stale rows', () => {
  assert.equal(historyView({isPending: false, error: new Error('500'), entries: 0, fresh: false}), 'error')
  assert.equal(historyView({isPending: false, error: new Error('500'), entries: 3, fresh: true}), 'error')
})

test('history view: a fresh read with no rows is empty, with rows a list', () => {
  assert.equal(historyView({isPending: false, error: null, entries: 0, fresh: true}), 'empty')
  assert.equal(historyView({isPending: false, error: null, entries: 2, fresh: true}), 'list')
})
