import {test} from 'node:test'
import assert from 'node:assert/strict'
import {errorsOf, validate} from './validation.ts'
import type {Doc, Schema} from './data.ts'

// A required slug in Sanity's shape (imported content, lib/slug-shape) with no `current`
// text is as empty as no slug: Required, so Publish is blocked.
const schema: Schema = {name: 'post', title: 'Post', fields: [{name: 'slug', type: 'slug', validation: {required: true}}]}
const doc = (fields: Record<string, unknown>) => ({_id: 'p', _publishedId: 'p', _type: 'post', _draft: true, _rev: 'r', _updatedAt: '', ...fields}) as Doc
const messages = (fields: Record<string, unknown>) => validate(doc(fields), schema).map((p) => `${p.path} ${p.level}: ${p.message}`)

test('a required slug whose current is empty or missing reads as Required', () => {
  assert.deepEqual(messages({slug: {_type: 'slug', current: ''}}), ['slug error: Required'])
  assert.deepEqual(messages({slug: {_type: 'slug'}}), ['slug error: Required'])
  assert.equal(errorsOf(validate(doc({slug: {_type: 'slug', current: ''}}), schema)).length, 1, 'Publish is blocked')
})

test('a required slug with text passes, in either shape', () => {
  assert.deepEqual(messages({slug: {_type: 'slug', current: 'hello'}}), [])
  assert.deepEqual(messages({slug: 'hello'}), [])
})
