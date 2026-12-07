import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Block, BlockOp} from './blocks.ts'
import type {Field, Schema} from './data.ts'
import type {FieldConditions} from './conditions.ts'
import {canvasLocked, checksCanvasBatch, hideDoc, showDoc} from './doc-lock.ts'
import {canvasAccess, paneFieldLock} from './form-lock.ts'
import {known} from './persons.fixture.ts'

const caption = {name: 'caption', type: 'string'} satisfies Field
const schema: Schema = {
  name: 'post',
  title: 'Post',
  fields: [
    {name: 'body', type: 'richText', editor: 'blocks', blocks: {
      of: [{name: 'callout', fields: [caption]}],
      inline: [{name: 'chip', fields: [caption]}],
    }},
  ],
}
const notAdmin: FieldConditions['readOnly'] = ({currentUser}) => !currentUser?.roles.some((r) => r.name === 'administrator')
const rules = {'post.body.callout.caption': {readOnly: notAdmin}, 'post.body.chip.caption': {readOnly: notAdmin}}
const callout = {id: 'a', type: 'callout', caption: 'Block caption'}
const chip = {type: 'chip', caption: 'Inline caption'}
const paragraph = {id: 'p', type: 'paragraph', content: [{type: 'text', value: 'Text'}, chip]}

function locked(blocks: Block[], ops: BlockOp[], role = 'editor') {
  const doc = {body: {blocks}}
  const id = 'post-with-blocks'
  const pane = {}
  showDoc(id, pane, false, paneFieldLock(() => ({schema, doc, rules, canvas: 'editable'}), known(role), () => {}))
  try {
    return canvasLocked(id, 'body', {doc, ops})
  } finally {
    hideDoc(id, pane)
  }
}

test('a field canvas batch cannot delete or replace a block holding a locked subfield', () => {
  const remove = [{op: 'remove-block', id: 'a'}]
  const replace = [{op: 'replace-block', id: 'a', block: {...callout, caption: 'Changed'}}]
  assert.equal(locked([callout], remove), true)
  assert.equal(locked([callout], replace), true)
  assert.equal(locked([callout], remove, 'administrator'), false)
  assert.equal(locked([callout], replace, 'administrator'), false)
})

test('a field canvas batch cannot delete or replace an inline object holding a locked subfield', () => {
  assert.equal(locked([paragraph], [{op: 'remove-block', id: 'p'}]), true)
  assert.equal(locked([paragraph], [{op: 'patch-block', id: 'p', patch: {content: [{...chip, caption: 'Changed'}]}}]), true)
  assert.equal(locked([paragraph], [{op: 'patch-block', id: 'p', patch: {content: []}}]), true)
})

test('a field canvas batch checks objects brought in by a paste or kept edit', () => {
  assert.equal(locked([], [{op: 'append-block', block: callout}]), true)
  const plain = {...paragraph, content: paragraph.content.slice(0, 1)}
  assert.equal(locked([plain], [{op: 'patch-block', id: 'p', patch: {content: paragraph.content}}]), true)
  assert.equal(locked([], [{op: 'append-block', block: plain}]), false)
})

test('the field canvas judges the server revision when a sibling changed meanwhile', () => {
  const id = 'post-with-new-lock'
  const pane = {}
  const doc = {body: {blocks: [callout]}, stage: 'draft'}
  const ops = [{op: 'remove-block', id: 'a'}]
  const rules: Record<string, FieldConditions> = {
    'post.body.callout.caption': {readOnly: ({document, parent, value, path}) =>
      document.stage === 'approved' && (parent as typeof callout).type === 'callout' && value === callout.caption && path.join('.') === 'body.callout.caption'},
  }
  showDoc(id, pane, false, paneFieldLock(() => ({schema, doc, rules, canvas: 'editable'}), known('editor'), () => {}))
  try {
    assert.equal(checksCanvasBatch(id, 'body'), true, 'this batch needs a document revision fence')
    assert.equal(canvasLocked(id, 'body', {doc, ops}), false)
    assert.equal(canvasLocked(id, 'body', {doc: {...doc, stage: 'approved'}, ops}), true)
  } finally {
    hideDoc(id, pane)
  }
})

test('the whole-document canvas cannot write around an object rule on the projected body', () => {
  const doc = {body: {blocks: []}}
  const user = known('editor')
  const mode = canvasAccess(user, {schema, doc, rules})
  assert.equal(mode, 'readOnly', 'a whole-document batch could introduce a protected value')
  assert.equal(canvasAccess(user, {schema, doc, rules: undefined}), 'editable')
  const id = 'post-with-whole-canvas'
  const pane = {}
  showDoc(id, pane, false, paneFieldLock(() => ({schema, doc, rules, canvas: mode}), user, () => {}))
  try {
    assert.equal(canvasLocked(id), true)
    assert.equal(canvasLocked(id, 'body', {doc, ops: [{op: 'append-block', block: paragraph}]}), true)
  } finally {
    hideDoc(id, pane)
  }
})

test('a guarded field refuses a batch when the server could resolve an id inside a container', () => {
  const section = {id: 's', type: 'section', blocks: [{id: 'p', type: 'paragraph', text: 'Inside'}]}
  const plain = {id: 'p', type: 'paragraph', text: 'Outside'}
  assert.equal(locked([section, plain], [{op: 'patch-block', id: 'p', patch: {text: 'Edited'}}]), true)
  assert.equal(locked([section], [{op: 'patch-block', id: 's', patch: {title: 'Edited'}}]), false)
})
