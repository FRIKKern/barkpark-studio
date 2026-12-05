import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {Field} from './data.ts'
import {newMemberItem} from './array-members.ts'

// A gallery whose image member starts with a caption: Sanity resolves an image member's
// initialValue too, so a new item opens with the caption filled.
test('a new image item starts with its member initial value', () => {
  const photo = {type: 'image', name: 'photo', initialValue: {caption: 'Photo'}} as Field
  assert.deepEqual(newMemberItem(photo, 'k'), {caption: 'Photo', _type: 'photo', _key: 'k'})
})

test('a new image item never starts with an asset, and has no values when the member has none', () => {
  const withAsset = {type: 'image', name: 'photo', initialValue: {caption: 'Photo', asset: {_type: 'reference', _ref: 'image-abc-1x1-png'}}} as Field
  assert.deepEqual(newMemberItem(withAsset, 'k'), {caption: 'Photo', _type: 'photo', _key: 'k'})
  assert.deepEqual(newMemberItem({type: 'image', name: 'image'} as Field, 'k'), {_type: 'image', _key: 'k'})
})
