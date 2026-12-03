// Review changes for a Portable Text field (node --test): an object block's changed fields by
// name, an image block's asset before and after. Made-up content only (the repo is public).
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ptChanges} from './pt-diff.ts'

const para = (key: string, text: string) => ({_key: key, _type: 'block', style: 'normal', markDefs: [], children: [{_key: `${key}s`, _type: 'span', marks: [], text}]})
const callout = (tone: string, text = 'Mind the step') => ({_key: 'c1', _type: 'callout', tone, text})
const image = (ref: string, alt = 'A cup') => ({_key: 'i1', _type: 'image', asset: {_type: 'reference', _ref: ref}, alt})

test('an object block lists the fields that changed in it, by name, before and after', () => {
  assert.deepEqual(ptChanges([para('p1', 'Hi'), callout('info')], [para('p1', 'Hi'), callout('warning')]), [
    {kind: 'object', key: 'c1', change: 'changed', type: 'callout', fields: [{name: 'tone', before: 'info', after: 'warning'}]},
  ])
  // A field set for the first time, or cleared: one side is missing.
  const [c] = ptChanges([{_key: 'c1', _type: 'callout'}], [callout('info')])
  assert.deepEqual(c, {kind: 'object', key: 'c1', change: 'changed', type: 'callout', fields: [{name: 'text', before: undefined, after: 'Mind the step'}, {name: 'tone', before: undefined, after: 'info'}]})
})

test('an image block swapped for another gives both asset refs, its other fields beside them', () => {
  const [c] = ptChanges([para('p1', 'Hi'), image('image-aaa-640x400-jpg')], [para('p1', 'Hi'), image('image-bbb-640x400-jpg', 'A mug')])
  assert.deepEqual(c, {
    kind: 'object',
    key: 'i1',
    change: 'changed',
    type: 'image',
    fields: [{name: 'alt', before: 'A cup', after: 'A mug'}],
    image: {before: 'image-aaa-640x400-jpg', after: 'image-bbb-640x400-jpg'},
  })
  // Only its alt text changed: no thumbnails, the field alone.
  const [alt] = ptChanges([image('image-aaa-640x400-jpg')], [image('image-aaa-640x400-jpg', 'A mug')])
  assert.equal('image' in alt!, false)
  // Added and removed: the one side, no fields.
  assert.deepEqual(ptChanges([para('p1', 'Hi')], [para('p1', 'Hi'), image('image-aaa-640x400-jpg')]), [
    {kind: 'object', key: 'i1', change: 'added', type: 'image', fields: [], image: {before: undefined, after: 'image-aaa-640x400-jpg'}},
  ])
  assert.deepEqual(ptChanges([image('image-aaa-640x400-jpg')], [])[0], {kind: 'object', key: 'i1', change: 'removed', type: 'image', fields: [], image: {before: 'image-aaa-640x400-jpg', after: undefined}})
})

test('an unchanged object block is left out', () => {
  const value = [para('p1', 'Hi'), callout('info'), image('image-aaa-640x400-jpg')]
  assert.deepEqual(ptChanges(value, structuredClone(value)), [])
  assert.deepEqual(ptChanges(value, [para('p1', 'Hi there'), callout('info'), image('image-aaa-640x400-jpg')]).map((c) => c.key), ['p1'])
})
