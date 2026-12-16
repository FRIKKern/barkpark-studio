import assert from 'node:assert/strict'
import {test} from 'node:test'
import {LOCKED_REASON, SCHEDULED_REASON, afterWrite, paneWriteLock} from './write-lock.ts'

const t = (en: string) => en

test('write lock: a scheduled draft locks the pane\'s controls outside the form, with the schedule\'s reason', () => {
  assert.deepEqual(paneWriteLock({canWrite: true, scheduled: true}, t), {canWrite: false, reason: SCHEDULED_REASON})
  assert.deepEqual(paneWriteLock({canWrite: true, scheduled: false}, t), {canWrite: true})
  // The seat's reason first: a read seat cannot pause the schedule either.
  assert.deepEqual(paneWriteLock({canWrite: false, editReason: 'You may not edit this document', scheduled: true}, t), {canWrite: false, reason: 'You may not edit this document'})
})

test('write lock: a write refused by the document lock says why, and never that it was made', () => {
  const said = afterWrite(false, 'Set document language to Norsk', {locked: true, reason: SCHEDULED_REASON}, t)
  assert.equal(said?.tone, 'caution')
  assert.notEqual(said?.title, 'Set document language to Norsk')
  assert.equal(said?.description, SCHEDULED_REASON)
  // Locked with no reason in hand (the lock came after the render): still said.
  assert.equal(afterWrite(false, 'Done', {locked: true}, t)?.description, LOCKED_REASON)
  // A field read-only for this person: the pane names the field itself.
  assert.equal(afterWrite(false, 'Done', {locked: false}, t), undefined)
  assert.deepEqual(afterWrite(undefined, 'Done', {locked: false}, t), {tone: 'default', title: 'Done'})
})

// The pane's controls ask here (components are not run by these tests; their wiring is read).
test('write lock: the Translations menu and the studio config\'s footer actions ask the schedule', async () => {
  const {readFile} = await import('node:fs/promises')
  const pane = await readFile(new URL('../components/DocumentPane.tsx', import.meta.url), 'utf8')
  const menu = await readFile(new URL('../components/TranslationsMenu.tsx', import.meta.url), 'utf8')
  // Footer actions: disabled with the lock's reason, never the seat's alone.
  assert.doesNotMatch(pane, /actionMenuItem\(action, canWrite, editReason\)/)
  assert.match(pane, /paneWriteLock\(\{canWrite, editReason, scheduled: schedule\?\.status === 'scheduled'\}/)
  assert.match(pane, /actionMenuItem\(action, actionLock\.canWrite, actionLock\.reason\)/)
  // Set document language: read-only (with the reason) while scheduled.
  assert.match(pane, /<TranslationsMenu [^>]*readOnly=\{[^}]*!paneLock\.canWrite\} reason=\{paneLock\.reason\}/)
  // Its toast: through afterWrite, so a refused write never says it was made.
  assert.match(menu, /afterWrite\(edit\(qc, doc, config\.languageField, language\.id\)/)
})
