// Sanity's fieldset and field group `hidden: true`: the box is not drawn, the group has no tab.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {effectiveGroup, fieldsetShows, groupShows} from './conditions.ts'
import type {Field, Group} from './data.ts'

const fields = [
  {name: 'title', type: 'string', group: 'content', fieldset: 's'},
  {name: 'seoTitle', type: 'string', group: 'seo'},
] as unknown as Field[]

test('a fieldset declared hidden: true is not drawn, though its field shows', () => {
  const visible = [fields[0]!]
  assert.equal(fieldsetShows(visible, {}, undefined, {name: 's', hidden: true}), false)
  assert.equal(fieldsetShows(visible, {}, undefined, {name: 's'}), true)
  assert.equal(fieldsetShows(visible, {}), true)
})

test('a group declared hidden: true has no tab, though its field shows', () => {
  assert.equal(groupShows(fields, 'seo', {}, undefined, {name: 'seo', hidden: true}), false)
  assert.equal(groupShows(fields, 'seo', {}, undefined, {name: 'seo'}), true)
})

test('asking for a hidden group gives the default group, else All fields', () => {
  const groups: Group[] = [{name: 'content', default: true}, {name: 'seo', hidden: true}]
  assert.equal(effectiveGroup(fields, 'seo', 'content', {}, undefined, groups), 'content')
  assert.equal(effectiveGroup(fields, 'seo', 'seo', {}, undefined, groups), '')
  assert.equal(effectiveGroup(fields, 'content', 'content', {}, undefined, groups), 'content')
  // Without the declarations, as before.
  assert.equal(effectiveGroup(fields, 'seo', 'content', {}), 'seo')
})
