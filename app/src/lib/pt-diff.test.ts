// Review changes for a Portable Text field (node --test): an object block's changed fields by
// name, an image block's asset before and after; a text block's style, marks and links.
// Made-up content only (the repo is public).
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ptChanges, type PtChange} from './pt-diff.ts'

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

type Span = {text: string; marks?: string[]}
const asText = (c: PtChange | undefined) => c as Extract<PtChange, {kind: 'text'}>
const block = (key: string, spans: Span[], more: Record<string, unknown> = {}) => ({
  _key: key,
  _type: 'block',
  style: 'normal',
  markDefs: [],
  children: spans.map((s, i) => ({_key: `${key}s${i}`, _type: 'span', marks: s.marks ?? [], text: s.text})),
  ...more,
})

test('a paragraph turned into Heading 2 says so, its words unchanged', () => {
  assert.deepEqual(ptChanges([para('p1', 'Tea time')], [{...para('p1', 'Tea time'), style: 'h2'}]), [
    {kind: 'text', key: 'p1', change: 'changed', segments: [{kind: 'same', text: 'Tea time'}], style: 'h2', styleChange: {before: 'normal', after: 'h2'}},
  ])
  // Made a bullet: the list it joined, from none.
  const [list] = ptChanges([para('p1', 'Tea')], [{...para('p1', 'Tea'), listItem: 'bullet', level: 1}])
  assert.deepEqual(list, {kind: 'text', key: 'p1', change: 'changed', segments: [{kind: 'same', text: 'Tea'}], listItem: 'bullet', listChange: {before: undefined, after: 'bullet'}})
})

test('a decorator added to unchanged words is a formatting change, the words split where it starts', () => {
  const before = [block('p1', [{text: 'Green tea please'}])]
  const after = [block('p1', [{text: 'Green '}, {text: 'tea', marks: ['strong']}, {text: ' please'}])]
  assert.deepEqual(ptChanges(before, after), [
    {kind: 'text', key: 'p1', change: 'changed', segments: [{kind: 'same', text: 'Green '}, {kind: 'same', text: 'tea', marks: ['strong']}, {kind: 'same', text: ' please'}], formatting: true},
  ])
  // Removed words keep the marks they had; an added block carries its own.
  const c = asText(ptChanges([block('p1', [{text: 'Old', marks: ['em']}, {text: ' tea'}])], [block('p1', [{text: 'New', marks: ['em']}, {text: ' tea'}])])[0])
  assert.deepEqual(c.segments, [{kind: 'removed', text: 'Old', marks: ['em']}, {kind: 'added', text: 'New', marks: ['em']}, {kind: 'same', text: ' tea'}])
  assert.equal(c.formatting, undefined)
  assert.deepEqual(ptChanges([], [block('p2', [{text: 'Hi', marks: ['strong', 'em']}])])[0], {kind: 'text', key: 'p2', change: 'added', segments: [{kind: 'added', text: 'Hi', marks: ['em', 'strong']}]})
})

test("a link's address changed, added or removed is named with the words it covers", () => {
  const link = (href: string) => [{_key: 'l1', _type: 'link', href}]
  const linked = (href: string) => block('p1', [{text: 'Read '}, {text: 'the menu', marks: ['l1']}], {markDefs: link(href)})
  assert.deepEqual(ptChanges([linked('https://example.com/a')], [linked('https://example.com/b')]), [
    {kind: 'text', key: 'p1', change: 'changed', segments: [{kind: 'same', text: 'Read the menu'}], annotations: [{key: 'l1', type: 'link', change: 'changed', text: 'the menu', href: {before: 'https://example.com/a', after: 'https://example.com/b'}}]},
  ])
  const plain = block('p1', [{text: 'Read the menu'}])
  const added = asText(ptChanges([plain], [linked('https://example.com/a')])[0])
  assert.deepEqual(added.annotations, [{key: 'l1', type: 'link', change: 'added', text: 'the menu', href: {before: undefined, after: 'https://example.com/a'}}])
  const removed = asText(ptChanges([linked('https://example.com/a')], [plain])[0])
  assert.deepEqual(removed.annotations, [{key: 'l1', type: 'link', change: 'removed', text: 'the menu', href: {before: 'https://example.com/a', after: undefined}}])
  // A link is no decorator: its words are not a formatting change.
  assert.equal(removed.formatting, undefined)
})
