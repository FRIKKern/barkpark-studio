import {test} from 'node:test'
import assert from 'node:assert/strict'
import {booleanBox} from './boolean-box.ts'
import {descId, fieldAria} from './field-aria.ts'

// A required 'I accept' switch with a description: the box shows the description under the
// title, and the switch is indeterminate until it is set either way (Sanity's BooleanInput).
test('boolean box: an unset switch is indeterminate; true and false are not', () => {
  const field = {name: 'accept', type: 'boolean'}
  assert.equal(booleanBox(field, undefined).indeterminate, true)
  assert.equal(booleanBox(field, null).indeterminate, true)
  assert.equal(booleanBox(field, false).indeterminate, false)
  assert.equal(booleanBox(field, true).indeterminate, false)
})

test('boolean box: the layout is the switch unless options.layout is checkbox', () => {
  assert.equal(booleanBox({}, true).layout, 'switch')
  assert.equal(booleanBox({options: {layout: 'checkbox'}}, true).layout, 'checkbox')
  assert.equal(booleanBox({options: {layout: 'switch'}}, true).layout, 'switch')
  assert.equal(booleanBox({options: ['checkbox']}, true).layout, 'switch')
})

test('boolean box: shows a text description; none for a blank or non-text one', () => {
  assert.deepEqual(booleanBox({description: 'You must accept the terms.'}, undefined), {layout: 'switch', indeterminate: true, description: 'You must accept the terms.'})
  assert.equal(booleanBox({description: '  '}, true).description, undefined)
  assert.equal(booleanBox({description: 42}, true).description, undefined)
  assert.equal('description' in booleanBox({}, true), false)
})

test('boolean box: the switch is described by its problem and its description, like every field', () => {
  const field = {name: 'accept', type: 'boolean', description: 'You must accept the terms.'}
  assert.ok(booleanBox(field, undefined).description)
  assert.deepEqual(fieldAria('accept', field, true), {'aria-describedby': `accept-problem ${descId('accept')}`, 'aria-invalid': 'true'})
})
