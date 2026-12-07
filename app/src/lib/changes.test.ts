import {test} from 'node:test'
import assert from 'node:assert/strict'
import {asText, authorsByField, changedFields, inlineDiffAt, revertSubField, sinceLastPublish, textDiff} from './changes.ts'

const rev = (id: string, action: string, author: string) => ({id, action, author, status: 'draft' as const, timestamp: ''})

test('changedFields lists only fields whose draft differs from published', () => {
  const schema = {name: 'post', title: 'Post', fields: [{name: 'title', type: 'string'}, {name: 'rating', type: 'number'}, {name: 'seo', type: 'composite'}]}
  const out = changedFields(schema, {title: 'A', rating: 1, seo: {x: 1}}, {title: 'B', rating: 1, seo: {x: 1}})
  assert.deepEqual(out.map((c) => c.field.name), ['title'])
})
test('authorsByField credits each change to the snapshot that made it', () => {
  const snaps: [ReturnType<typeof rev>, Record<string, unknown>][] = [
    [rev('3', 'update', 'b@x'), {title: 'C', excerpt: 'E2'}],
    [rev('2', 'update', 'a@x'), {title: 'B', excerpt: 'E2'}],
    [rev('1', 'create', 'a@x'), {title: 'B', excerpt: 'E1'}],
    [rev('0', 'publish', 'a@x'), {title: 'A', excerpt: 'E1'}],
  ]
  const m = authorsByField(snaps)
  assert.deepEqual(m.get('title'), ['b@x', 'a@x'])
  assert.deepEqual(m.get('excerpt'), ['a@x'])
})
test('sinceLastPublish stops at the newest publish', () => {
  const {draft, publish} = sinceLastPublish([rev('3', 'update', 'a'), rev('2', 'create', 'a'), rev('1', 'publish', 'a'), rev('0', 'create', 'a')])
  assert.deepEqual(draft.map((r) => r.id), ['3', '2'])
  assert.equal(publish?.id, '1')
})
test('textDiff and asText', () => {
  assert.deepEqual(textDiff('Fixture post 24', 'History fixture v7').map((s) => s.kind).includes('removed'), true)
  assert.equal(asText({blocks: [{content: [{type: 'text', value: 'Hi'}]}, {text: 'Head'}]}), 'Hi\nHead')
  // An inline object keeps its words in the diff (J11 chip).
  assert.equal(asText({blocks: [{content: [{type: 'text', value: 'Status '}, {type: 'chip', text: 'Reviewed', tone: 'positive'}]}]}), 'Status Reviewed')
  assert.equal(asText({x: 1}), undefined)
  assert.equal(asText([{_type: 'block', children: [{text: 'Hi'}]}, {_type: 'block', children: [{text: 'there'}]}]), 'Hi\nthere')
})
test('inlineDiffAt reads the published value at a nested path', () => {
  const published = {title: 'A', seo: {metaTitle: 'Old title', metaDescription: 'Same'}, items: [{_key: 'k1', label: 'One'}]}
  // A string inside an object changed: marked, with the published text to diff against.
  assert.deepEqual(inlineDiffAt(published, 'seo.metaTitle', 'New title'), {changed: true, before: 'Old title'})
  // An unchanged nested value is not marked.
  assert.deepEqual(inlineDiffAt(published, 'seo.metaDescription', 'Same'), {changed: false, before: 'Same'})
  // The parent object is missing from the published version: all of the text is added.
  assert.deepEqual(inlineDiffAt({title: 'A'}, 'seo.metaTitle', 'Hi'), {changed: true, before: undefined})
  assert.equal(inlineDiffAt({title: 'A'}, 'seo.metaTitle', undefined).changed, false)
  // A top-level field, as before.
  assert.deepEqual(inlineDiffAt(published, 'title', 'B'), {changed: true, before: 'A'})
  assert.equal(inlineDiffAt(published, 'title', 'A').changed, false)
  // Into an array item by its key.
  assert.deepEqual(inlineDiffAt(published, 'items[_key=="k1"].label', 'Uno'), {changed: true, before: 'One'})
  // Nothing published: nothing is marked.
  assert.equal(inlineDiffAt(null, 'seo.metaTitle', 'Hi').changed, false)
})
test('revertSubField sets one sub-field back and keeps the others', () => {
  const before = {_type: 'image', asset: {_ref: 'image-old'}, alt: 'Old alt', crop: {top: 0}}
  const after = {_type: 'image', asset: {_ref: 'image-new'}, alt: 'New alt', crop: {top: 0.1}, caption: 'Added'}
  // Restore a sub-key: the alt goes back, the new image and crop stay.
  assert.deepEqual(revertSubField(before, after, 'alt'), {_type: 'image', asset: {_ref: 'image-new'}, alt: 'Old alt', crop: {top: 0.1}, caption: 'Added'})
  // Remove one that was added.
  assert.deepEqual(revertSubField(before, after, 'caption'), {_type: 'image', asset: {_ref: 'image-new'}, alt: 'New alt', crop: {top: 0.1}})
  // Keep the other sub-keys of an object; the value now is not changed in place.
  const now = {title: 'New', description: 'Same'}
  assert.deepEqual(revertSubField({title: 'Old', description: 'Same'}, now, 'title'), {title: 'Old', description: 'Same'})
  assert.deepEqual(now, {title: 'New', description: 'Same'})
  // Nothing before: the sub-field is removed.
  assert.deepEqual(revertSubField(undefined, {alt: 'x', caption: 'y'}, 'alt'), {caption: 'y'})
})
