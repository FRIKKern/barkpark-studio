import assert from 'node:assert/strict'
import {test} from 'node:test'
import {actionMenuItem, inputFor, studioBrand} from './plugins.ts'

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

test('plugin action item: a confirm names its buttons, a dialog or popover opens as a modal that runs onClose', () => {
  const onHandle = () => {}
  const own = actionMenuItem({label: 'A', onHandle, dialog: {type: 'confirm', message: 'Sure?', confirmButtonText: 'Yes', cancelButtonText: 'No'}}, true)
  assert.deepEqual([own.confirm!.action, own.confirm!.cancel, own.modal], ['Yes', 'No', undefined])
  // Unset: the pane's Confirm and Cancel.
  const plain = actionMenuItem({label: 'A', onHandle, dialog: {type: 'confirm', message: 'Sure?'}}, true).confirm!
  assert.deepEqual([plain.action, plain.cancel], [undefined, undefined])
  let closed = 0
  const dialog = actionMenuItem({label: 'A', onHandle, dialog: {type: 'dialog', header: 'H', content: 'Body', footer: 'Foot', onClose: () => closed++}}, true)
  assert.equal(dialog.confirm, undefined)
  assert.deepEqual([dialog.modal!.header, dialog.modal!.content, dialog.modal!.footer], ['H', 'Body', 'Foot'])
  dialog.modal!.close()
  assert.equal(closed, 1)
  const popover = actionMenuItem({label: 'A', onHandle, dialog: {type: 'popover', content: 'Pop', onClose: () => closed++}}, true).modal!
  assert.deepEqual([popover.header, popover.content, popover.footer], [undefined, 'Pop', undefined])
  popover.close()
  assert.equal(closed, 2)
})

test('custom input: a field in an array\'s items resolves to its key without the item, in every item', () => {
  const inputs = {'post.excerpt': 'counted', 'post.links.title': 'linkTitle', 'post.seo.metaTitle': 'meta'}
  assert.equal(inputFor(inputs, 'post', 'excerpt'), 'counted')
  assert.equal(inputFor(inputs, 'post', 'links[_key=="a"].title'), 'linkTitle')
  assert.equal(inputFor(inputs, 'post', 'links[_key=="b"].title'), 'linkTitle')
  assert.equal(inputFor(inputs, 'post', 'seo.metaTitle'), 'meta')
  // Another field in the item, another type, or no config: the default input.
  assert.equal(inputFor(inputs, 'post', 'links[_key=="a"].url'), undefined)
  assert.equal(inputFor(inputs, 'author', 'links[_key=="a"].title'), undefined)
  assert.equal(inputFor(undefined, 'post', 'excerpt'), undefined)
  // A key written with the exact item path still matches that one item.
  assert.equal(inputFor({'post.links[_key=="a"].title': 'one'}, 'post', 'links[_key=="a"].title'), 'one')
})

test('custom input: an object or image field resolves by its own path, its subfields by theirs', () => {
  const inputs = {'post.seo': 'seo', 'post.mainImage': 'image', 'post.links.meta': 'linkMeta'}
  assert.equal(inputFor(inputs, 'post', 'seo'), 'seo')
  assert.equal(inputFor(inputs, 'post', 'mainImage'), 'image')
  // An object in an array's items: the item left out, in every item.
  assert.equal(inputFor(inputs, 'post', 'links[_key=="a"].meta'), 'linkMeta')
  // A subfield of the object has its own key: the object's input is not drawn again inside it.
  assert.equal(inputFor(inputs, 'post', 'seo.metaTitle'), undefined)
  assert.equal(inputFor(inputs, 'post', 'mainImage.alt'), undefined)
  assert.equal(inputFor(inputs, 'author', 'seo'), undefined)
})
