import {test} from 'node:test'
import assert from 'node:assert/strict'
import {plainReason} from './plain-reason.ts'

test('server faults read as plain words; a refusal keeps its own message', () => {
  assert.equal(plainReason('internal_error'), 'Barkpark could not finish this. Try again.')
  assert.equal(plainReason('rev_mismatch'), 'Someone else changed this document at the same time. Try again.')
  assert.equal(plainReason('precondition_failed'), plainReason('rev_mismatch'))
  assert.equal(plainReason('storage_unavailable'), 'Barkpark is busy. Try again in a moment.')
  assert.equal(plainReason('validation_failed'), undefined)
  assert.equal(plainReason(undefined), undefined)
})

test('a fixed_document refusal that names no type is still a whole sentence', () => {
  assert.equal(plainReason('fixed_document'), 'This type has a fixed set of documents. A new one cannot be created.')
  assert.equal(plainReason('fixed_document', undefined, {action: 'delete'}), 'This document is one of a fixed set of documents, so it cannot be deleted.')
  assert.equal(plainReason('fixed_document', undefined, {action: 'create', type: 'side'}), 'side has a fixed set of documents. A new one cannot be created.')
})
