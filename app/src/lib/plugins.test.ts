import assert from 'node:assert/strict'
import {test} from 'node:test'
import {actionMenuItem, studioBrand} from './plugins.ts'

test('studio brand: initials skip words that start with a dash or punctuation', () => {
  assert.equal(studioBrand('Gyldendal - Pensum Studio').initials, 'GP')
  assert.equal(studioBrand('Gyldendal Agency Studio').initials, 'GA')
  assert.equal(studioBrand('(Beta) Studio').initials, 'B')
  assert.equal(studioBrand('Øya 2 Studio').initials, 'Ø2')
  assert.equal(studioBrand(undefined).initials, 'B')
})

test('plugin action item: the plugin\'s reason before the pane\'s, disabled by either', () => {
  const onHandle = () => {}
  const off = actionMenuItem({label: 'Publish to site', onHandle, disabled: true, title: 'Needs an excerpt'}, true)
  assert.deepEqual([off.disabled, off.title], [true, 'Needs an excerpt'])
  const locked = actionMenuItem({label: 'Publish to site', onHandle}, false, 'You may not edit this document')
  assert.deepEqual([locked.disabled, locked.title], [true, 'You may not edit this document'])
  assert.equal(actionMenuItem({label: 'A', onHandle, title: 'Mine'}, false, 'Locked').title, 'Mine')
  const open = actionMenuItem({label: 'A', onHandle}, true)
  assert.deepEqual([open.disabled, open.title, open.className, open.confirm], [false, undefined, 'menu-item', undefined])
  assert.equal(actionMenuItem({label: 'A', onHandle, tone: 'critical'}, true).className, 'menu-item danger')
})

test('plugin action item: a confirm runs onConfirm (or onHandle) on Confirm, onCancel on Cancel only', async () => {
  const calls: string[] = []
  const action = {label: 'Unmark featured', onHandle: () => calls.push('handle'), dialog: {type: 'confirm' as const, message: 'Sure?', onCancel: () => calls.push('cancel')}}
  const cancelled = actionMenuItem(action, true).confirm!
  assert.deepEqual([cancelled.message, cancelled.tone], ['Sure?', 'primary'])
  cancelled.close()
  assert.deepEqual(calls, ['cancel'])
  const confirmed = actionMenuItem(action, true).confirm!
  await confirmed.run()
  confirmed.close()
  assert.deepEqual(calls, ['cancel', 'handle'])
  const own = actionMenuItem({...action, tone: 'critical', dialog: {...action.dialog, onConfirm: () => calls.push('confirm')}}, true).confirm!
  assert.equal(own.tone, 'danger')
  await own.run()
  assert.deepEqual(calls, ['cancel', 'handle', 'confirm'])
})
