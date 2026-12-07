// A task error in an nb workspace reads in Norwegian, without the status code; a duplicate says (kopi).
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {duplicateOf, taskErrorText, taskErrorWords} from './task-activity.ts'
import tasks from '../i18n/nb/tasks.ts'
import barkpark from '../i18n/nb/barkpark.ts'

const NB: Record<string, string> = {...tasks, ...barkpark}
const nbT = (en: string) => NB[en] ?? en
const en = (s: string) => s

test('task errors: a failed save reads in Norwegian, with no status code', () => {
  const words = taskErrorWords('Could not save the task (500)', nbT)
  assert.equal(words, 'Oppgaven ble ikke lagret. Prøv igjen.')
  assert.doesNotMatch(words!, /\d/)
  assert.equal(taskErrorWords('Could not save the task (404)', nbT), words)
})

test('task errors: each known message has its own words', () => {
  assert.equal(taskErrorWords('Task not found (404)', nbT), 'Fant ikke oppgaven. Den kan være slettet.')
  assert.equal(taskErrorWords('Could not load the task (502)', nbT), 'Kunne ikke laste oppgaven.')
  assert.equal(taskErrorWords('Could not load the tasks (500)', nbT), 'Kunne ikke laste oppgavene.')
  assert.equal(taskErrorWords('The task kept changing. Try again.', nbT), 'Oppgaven ble endret underveis. Prøv igjen.')
  assert.equal(taskErrorWords('Title is required', nbT), 'Tittel er påkrevd')
  assert.equal(taskErrorWords('Task not found (404)', en), 'The task was not found. It may have been deleted.')
})

test('task errors: an unknown message gives undefined, and the toast shows it as is', () => {
  assert.equal(taskErrorWords('Failed to fetch', nbT), undefined)
  assert.equal(taskErrorText(new Error('Failed to fetch'), nbT), 'Failed to fetch')
  assert.equal(taskErrorText(new Error('Could not save the task (500)'), nbT), 'Oppgaven ble ikke lagret. Prøv igjen.')
})

test('duplicate: the copy says (kopi) in nb, (copy) in English', () => {
  assert.equal(duplicateOf({title: 'Fix'}, nbT).title, 'Fix (kopi)')
  assert.equal(duplicateOf({title: 'Fix'}, en).title, 'Fix (copy)')
  assert.equal(duplicateOf({title: 'Fix'}).title, 'Fix (copy)')
})
