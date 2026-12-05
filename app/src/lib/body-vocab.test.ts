import {test} from 'node:test'
import assert from 'node:assert/strict'
import {titleOf, toolbarVocabulary} from './body-vocab.ts'

test('the toolbar keeps styles, marks and lists declared as {title, value}, and a bare link annotation', () => {
  const v = toolbarVocabulary({
    styles: ['normal', {title: 'Heading', value: 'h2'}],
    marks: [{title: 'Bold', value: 'strong'}, 'strikethrough'],
    lists: [{title: 'Bullets', value: 'bullet'}],
    annotations: ['link'],
  })
  assert.deepEqual(v.styles, [{name: 'normal'}, {name: 'h2', title: 'Heading'}])
  assert.deepEqual(v.marks, [{name: 'strong', title: 'Bold'}, {name: 'strikethrough'}])
  assert.deepEqual(v.lists, [{name: 'bullet', title: 'Bullets'}])
  assert.equal(v.link, true)
  assert.equal(titleOf(v.styles, 'h2'), 'Heading')
  assert.equal(titleOf(v.styles, 'normal'), undefined)
})

test('a field that declares nothing gets every tool', () => {
  const v = toolbarVocabulary({})
  assert.deepEqual(v.styles.map((s) => s.name), ['normal', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'])
  assert.deepEqual(v.marks.map((m) => m.name), ['strong', 'em', 'code', 'underline', 'strikethrough'])
  assert.deepEqual(v.lists.map((l) => l.name), ['bullet', 'number'])
  assert.equal(v.link, true)
  assert.deepEqual(toolbarVocabulary(undefined), v)
})

test("Sanity's nested marks and its strike-through name reach the toolbar; no link annotation, no link tool", () => {
  const v = toolbarVocabulary({marks: {decorators: [{title: 'Strike', value: 'strike-through'}], annotations: [{name: 'internalLink', type: 'object'}]}})
  assert.deepEqual(v.marks, [{name: 'strikethrough', title: 'Strike'}])
  assert.equal(v.link, false)
  assert.deepEqual(toolbarVocabulary({styles: ['normal', 'pullquote']}).styles, [{name: 'normal'}])
})
