// Sanity's fieldset and field group take `hidden: true`: the fieldset is not drawn, the group has no tab.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {effectiveGroup, fieldsetShows, groupShows} from './conditions.ts'
import type {Field} from './data.ts'

const title = {name: 'title', type: 'string', group: 'content', fieldset: 's'} as unknown as Field
const slug = {name: 'slug', type: 'slug', group: 'seo'} as unknown as Field

test('a fieldset declared hidden: true is not drawn, though a field in it shows', () => {
  assert.equal(fieldsetShows([title], {}, undefined, {name: 's', hidden: true}), false)
  assert.equal(fieldsetShows([title], {}, undefined, {name: 's'}), true)
  assert.equal(fieldsetShows([title], {}), true)
})

test('a group declared hidden: true has no tab, though a field in it shows', () => {
  assert.equal(groupShows([title, slug], 'seo', {}, undefined, {name: 'seo', hidden: true}), false)
  assert.equal(groupShows([title, slug], 'seo', {}, undefined, {name: 'seo'}), true)
  assert.equal(groupShows([title, slug], 'seo', {}), true)
})

test('asking for a hidden group gives the default group, then All fields', () => {
  const groups = [{name: 'content', default: true}, {name: 'seo', hidden: true}]
  assert.equal(effectiveGroup([title, slug], 'seo', 'content', {}, undefined, groups), 'content')
  assert.equal(effectiveGroup([title, slug], 'content', 'content', {}, undefined, groups), 'content')
  // The default hidden too: All fields, where its fields still show.
  assert.equal(effectiveGroup([title, slug], 'seo', 'seo', {}, undefined, groups), '')
  // No declarations passed: as before.
  assert.equal(effectiveGroup([title, slug], 'seo', 'content', {}), 'seo')
})
