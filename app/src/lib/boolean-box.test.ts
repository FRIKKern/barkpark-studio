import {test} from 'node:test'
import assert from 'node:assert/strict'
import {booleanBox} from './boolean-box.ts'
import {descId, fieldAria, problemId} from './field-aria.ts'

// A required "I accept" switch with a description: unset, it is indeterminate and shows the
// description in its box; the control is described by the problem first, then that description.
test('boolean box: an unset switch is indeterminate and keeps its description', () => {
  const accept = {name: 'accept', type: 'boolean', description: 'You must accept the terms.', validation: {required: true}}
  assert.deepEqual(booleanBox(accept, undefined), {layout: 'switch', checked: false, indeterminate: true, description: 'You must accept the terms.'})
  assert.equal(booleanBox(accept, null).indeterminate, true)
  assert.deepEqual(fieldAria('accept', accept, true), {'aria-describedby': `${problemId('accept')} ${descId('accept')}`, 'aria-invalid': 'true'})
})

test('boolean box: a set value is on or off, never indeterminate', () => {
  assert.deepEqual(booleanBox({}, true), {layout: 'switch', checked: true, indeterminate: false, description: undefined})
  assert.deepEqual(booleanBox({}, false), {layout: 'switch', checked: false, indeterminate: false, description: undefined})
})

test('boolean box: options.layout checkbox; an empty or non-text description is none', () => {
  assert.equal(booleanBox({options: {layout: 'checkbox'}}, undefined).layout, 'checkbox')
  assert.equal(booleanBox({options: {layout: 'switch'}}, undefined).layout, 'switch')
  assert.equal(booleanBox({options: [{title: 'a', value: 'a'}]}, undefined).layout, 'switch')
  assert.equal(booleanBox({description: ''}, true).description, undefined)
  assert.equal(booleanBox({description: 3}, true).description, undefined)
})
