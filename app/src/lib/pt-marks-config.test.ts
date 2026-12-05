// A rich text field declared as Sanity writes it, marks: {decorators, annotations}, offers
// those marks and no others; Barkpark's flat form (marks or decorators, annotations beside) keeps working.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {declaredEntry, declaredVocabulary, markdownNames, offeredAnnotations} from './pt-value.ts'

const internalLink = {name: 'internalLink', type: 'object', fields: [{name: 'reference', type: 'reference', to: [{type: 'page'}]}]}
const nested = {blocks: {marks: {decorators: [{title: 'Strong', value: 'strong'}], annotations: [internalLink]}}}

test('nested marks: only the declared decorators and annotations', () => {
  const v = declaredVocabulary(nested)
  assert.deepEqual(v.decorators, [{name: 'strong', title: 'Strong'}])
  assert.deepEqual(v.annotations.map((a) => a.name), ['internalLink'])
  assert.deepEqual(offeredAnnotations(nested, []).map((a) => a.name), ['internalLink'])
  assert.equal(markdownNames(nested).italicDecorator, undefined)
  assert.equal(markdownNames(nested).boldDecorator, 'strong')
  assert.deepEqual(declaredEntry(nested, 'annotation', 'internalLink'), internalLink)
})

test('nested marks: an empty decorators list means none; no annotations declared keeps the defaults', () => {
  const f = {blocks: {marks: {decorators: []}}}
  assert.deepEqual(declaredVocabulary(f).decorators, [])
  assert.deepEqual(declaredVocabulary(f).annotations, [{name: 'link'}])
  assert.deepEqual(offeredAnnotations(f, []).map((a) => a.name), ['link'])
})

test('the flat form reads as before', () => {
  const f = {blocks: {marks: ['strong', 'strikethrough'], annotations: [internalLink]}}
  assert.deepEqual(declaredVocabulary(f).decorators, [{name: 'strong'}, {name: 'strike-through'}])
  assert.deepEqual(offeredAnnotations(f, []).map((a) => a.name), ['internalLink'])
  assert.deepEqual(declaredVocabulary({blocks: {decorators: ['em']}}).decorators, [{name: 'em'}])
  assert.equal(declaredVocabulary({blocks: {}}).decorators.length, 5)
})
