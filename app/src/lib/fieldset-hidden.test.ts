// Sanity's fieldset and group declarations take `hidden: true`: the fieldset is not drawn, the group has no tab.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {effectiveGroup, fieldsetShows, groupShows} from './conditions.ts'
import type {Field, Group} from './data.ts'

const doc = {}
const title = {name: 'title', type: 'string', group: 'main'} as unknown as Field
const seo = {name: 'seo', type: 'string', group: 'meta'} as unknown as Field
const fields = [title, seo]

test('a fieldset declared hidden: true is not drawn, though a field in it shows', () => {
  assert.equal(fieldsetShows([title], doc, undefined, {name: 's', hidden: true}), false)
  assert.equal(fieldsetShows([title], doc, undefined, {name: 's'}), true)
  assert.equal(fieldsetShows([title], doc), true)
})

test('a group declared hidden: true has no tab, though a field in it shows', () => {
  assert.equal(groupShows(fields, 'meta', doc, undefined, {name: 'meta', hidden: true}), false)
  assert.equal(groupShows(fields, 'meta', doc, undefined, {name: 'meta'}), true)
})

test('asking for a hidden group gives the default group, else All fields', () => {
  const groups: Group[] = [{name: 'main', default: true}, {name: 'meta', hidden: true}]
  assert.equal(effectiveGroup(fields, 'meta', 'main', doc, undefined, groups), 'main')
  assert.equal(effectiveGroup(fields, 'main', 'main', doc, undefined, groups), 'main')
  // The default itself hidden: All fields ('').
  assert.equal(effectiveGroup(fields, 'meta', 'meta', doc, undefined, groups), '')
  // Without the declarations, as before: the group shows while its field does.
  assert.equal(effectiveGroup(fields, 'meta', 'main', doc), 'meta')
})
