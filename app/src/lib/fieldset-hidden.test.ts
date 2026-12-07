// A fieldset or field group declared hidden: true is not drawn, as in Sanity; its fields' values are kept.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {effectiveGroup, fieldsetShows, groupShows} from './conditions.ts'
import type {Field} from './data.ts'

const a = {name: 'a', type: 'string', fieldset: 's', group: 'seo'} as unknown as Field
const b = {name: 'b', type: 'string', group: 'content'} as unknown as Field

test('a fieldset declared hidden: true is not drawn, though a field in it shows', () => {
  assert.equal(fieldsetShows([a], {}, undefined, {name: 's', hidden: true}), false)
  assert.equal(fieldsetShows([a], {}, undefined, {name: 's'}), true)
  assert.equal(fieldsetShows([a], {}), true)
})

test('a group declared hidden: true has no tab', () => {
  assert.equal(groupShows([a, b], 'seo', {}, undefined, {name: 'seo', hidden: true}), false)
  assert.equal(groupShows([a, b], 'seo', {}, undefined, {name: 'seo'}), true)
})

test('asking for a hidden group gives the default group, then All fields', () => {
  const groups = [{name: 'content', default: true}, {name: 'seo', hidden: true}]
  assert.equal(effectiveGroup([a, b], 'seo', 'content', {}, undefined, groups), 'content')
  assert.equal(effectiveGroup([a, b], 'content', 'content', {}, undefined, groups), 'content')
  // The default group itself hidden: All fields, where its fields still show.
  assert.equal(effectiveGroup([a, b], 'content', 'content', {}, undefined, [{name: 'content', default: true, hidden: true}]), '')
  assert.equal(effectiveGroup([a, b], 'seo', 'content', {}), 'seo') // no declarations: as before
})
