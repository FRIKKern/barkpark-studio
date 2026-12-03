import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {Field} from './data.ts'
import {commentTrail, trailSteps} from './comment-trail.ts'

// A made-up post: a title, an SEO object, and an array of slides with their own fields.
const slide: Field = {name: 'slide', type: 'composite', fields: [{name: 'heading', title: 'Heading', type: 'string'}, {name: 'caption', title: 'Caption', type: 'text'}]}
const fields: Field[] = [
  {name: 'title', title: 'Title', type: 'string'},
  {name: 'seo', title: 'SEO', type: 'composite', fields: [{name: 'metaTitle', title: 'Meta title', type: 'string'}]},
  {name: 'slides', title: 'Slides', type: 'arrayOf', of: slide},
]
const doc = {
  title: 'Hello',
  seo: {metaTitle: 'Hi'},
  slides: [
    {_key: 'k1', heading: 'Opening shot', caption: 'One'},
    {_key: 'k2', caption: 'Two'},
  ],
}

test('a path splits into names, keyed items and places', () => {
  assert.deepEqual(trailSteps('slides[_key=="k1"].caption'), [{name: 'slides'}, {key: 'k1'}, {name: 'caption'}])
  assert.deepEqual(trailSteps('list[2]'), [{name: 'list'}, {index: 2}])
})

test('a top-level field reads as its title', () => {
  assert.deepEqual(commentTrail(fields, doc, 'title'), ['Title'])
})

test('a nested field reads as titles at every depth', () => {
  assert.deepEqual(commentTrail(fields, doc, 'seo.metaTitle'), ['SEO', 'Meta title'])
})

test('a field in an array item reads with the item title, never its _key', () => {
  const trail = commentTrail(fields, doc, 'slides[_key=="k1"].caption')
  assert.deepEqual(trail, ['Slides', 'Opening shot', 'Caption'])
  assert.ok(!trail.join(' ').includes('k1'))
})

test('an item without a title reads as its place', () => {
  assert.deepEqual(commentTrail(fields, doc, 'slides[_key=="k2"].caption'), ['Slides', '#2', 'Caption'])
  assert.deepEqual(commentTrail(fields, doc, 'slides[1]'), ['Slides', '#2'])
})

test('an item no longer in the document reads as an ellipsis, not its _key', () => {
  assert.deepEqual(commentTrail(fields, doc, 'slides[_key=="gone"].caption'), ['Slides', '…', 'caption'])
})

test('a field the schema no longer has keeps its name', () => {
  assert.deepEqual(commentTrail(fields, doc, 'subtitle'), ['subtitle'])
  assert.deepEqual(commentTrail(fields, doc, 'seo.keywords'), ['SEO', 'keywords'])
})

test('a member preview title wins over the first text field', () => {
  const previewed: Field = {...slide, preview: {title: 'caption'}} as Field
  const own: Field[] = [{name: 'slides', title: 'Slides', type: 'arrayOf', of: previewed}]
  assert.deepEqual(commentTrail(own, doc, 'slides[_key=="k1"]'), ['Slides', 'One'])
})
