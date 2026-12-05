import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {Doc, Field, Schema} from './data.ts'
import {docListPreview, previewTitle} from './doc-preview.ts'

// A type with no list_preview whose title field is called heading, as Sanity guesses it.
const fields: Field[] = [{name: 'kicker', type: 'string'}, {name: 'heading', type: 'string'}, {name: 'photo', type: 'image'}] as Field[]
const feature = {name: 'feature', title: 'Feature', fields} as Schema
const doc = (v: Record<string, unknown>) => ({_id: 'a', _type: 'feature', ...v}) as unknown as Doc

test('a type without list_preview titles its rows by the guessed field and shows its first image', () => {
  assert.equal(previewTitle(doc({kicker: 'News', heading: 'Hi'}), feature), 'Hi')
  assert.equal(docListPreview(feature)?.media, 'photo')
  assert.equal(previewTitle(doc({}), feature), 'Untitled')
  assert.equal(previewTitle(doc({}), {...feature, listPreview: {}}), 'Untitled')
})

test('a list_preview of its own still wins over the guess', () => {
  const own = {...feature, listPreview: {title: 'kicker'}}
  assert.equal(previewTitle(doc({kicker: 'News', heading: 'Hi'}), own), 'News')
  assert.equal(docListPreview(own)?.media, undefined)
})

test('a type with no string field keeps the title and name fallback', () => {
  const bare = {name: 'bare', title: 'Bare', fields: [{name: 'body', type: 'text'}]} as Schema
  assert.equal(previewTitle(doc({name: 'Named'}), bare), 'Named')
  assert.equal(previewTitle(null, bare, (en) => `[${en}]`), '[Untitled]')
})
