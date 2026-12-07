import {test} from 'node:test'
import assert from 'node:assert/strict'
import {queryError} from './vision-error.ts'

test('a query string with a broken % escape shows Barkpark\'s error with carets, not a thrown URIError', () => {
  const q = 'post?filter[ti%E0][eq]=x'
  const message = 'unknown filter operator "eq" on field "ti%E0"; valid operators: eq'
  const e = queryError(q, JSON.stringify({error: {message, details: {op: 'eq', field: 'ti%E0'}}}))!
  assert.equal(e.message, message)
  assert.deepEqual(e.spot, {line: q, lineNumber: 1, column: 5, columnEnd: q.length})
  assert.equal(q.slice(e.spot!.column, e.spot!.columnEnd), 'filter[ti%E0][eq]=x')
})
