import {test} from 'node:test'
import assert from 'node:assert/strict'
import {actionFailure, plainReason} from './plain-reason.ts'
import nbDocument from '../i18n/nb/document.ts'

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

test('a failed schema action reads as a sentence in the studio language, never a status code', () => {
  const t = (en: string) => `nb:${en}`
  assert.equal(actionFailure({error: {code: 'internal_error', message: 'x'}}, 500, t), 'nb:Barkpark could not finish this. Try again.')
  assert.equal(actionFailure({error: {code: 'not_allowed', message: 'Only admins run this'}}, 403, t), 'Only admins run this')
  assert.equal(actionFailure({error: 'Plugin refused'}, 422, t), 'Plugin refused')
  const fallback = actionFailure({}, 502, t)
  assert.equal(fallback, 'nb:Barkpark could not run this action.')
  assert.doesNotMatch(fallback, /\d/)
  assert.equal(actionFailure({error: {code: 'x', message: ''}}, 500, t), fallback)
})

test('I6014: a Barkpark without publish review says it needs an update, in English and Norwegian', () => {
  const en = plainReason('publish_review_unsupported')!
  assert.equal(en, 'This Barkpark server cannot show a publish review yet, so nothing was published. Barkpark needs an update before you can publish from this studio.')
  const nb = plainReason('publish_review_unsupported', (s) => (nbDocument as Record<string, string>)[s] ?? `MISSING: ${s}`)!
  assert.equal(nb, 'Denne Barkpark-serveren kan ikke vise en publiseringsgjennomgang ennå, så ingenting ble publisert. Barkpark må oppdateres før du kan publisere fra dette studioet.')
})
