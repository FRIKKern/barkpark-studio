import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Block, BlockOp} from './blocks.ts'
import type {Field, Schema} from './data.ts'
import {canvasObjectsReadOnly, withFieldsetLocks, type Condition, type FieldConditions} from './conditions.ts'
import {canvasLocked, checksCanvasBatch, hideDoc, showDoc} from './doc-lock.ts'
import {canvasAccess, paneFieldLock, type CanvasBody} from './form-lock.ts'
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

function withFieldCanvas<T>(body: CanvasBody, run: (id: string) => T, role = 'editor'): T {
  const id = 'post-with-blocks'
  const pane = {}
  showDoc(id, pane, false, paneFieldLock(() => ({...body, canvas: 'editable'}), known(role), () => {}))
  try {
    return run(id)
  } finally {
    hideDoc(id, pane)
  }
}

function locked(blocks: Block[], ops: BlockOp[], role = 'editor') {
  const doc = {body: {blocks}}
  return withFieldCanvas({schema, doc, rules}, (id) => canvasLocked(id, 'body', {doc, ops}), role)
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

test('a double quote in a nested item key cannot bypass a canvas object rule', () => {
  const items: Field = {name: 'items', type: 'arrayOf', of: {name: 'item', type: 'composite', fields: [{name: 'secret', type: 'string'}]}}
  const nestedSchema = {...schema, fields: [{...schema.fields[0]!, blocks: {of: [{name: 'callout', fields: [items]}]}}]}
  const nestedRules = {'post.body.callout.items.secret': {readOnly: notAdmin}}
  const block = {...callout, items: [{_type: 'item', _key: 'k1', secret: 'Protected'}]}
  const malformed = {...block, items: [{...block.items[0]!, _key: 'k"1'}]}
  const doc = {body: {blocks: [block]}}
  const remove = [{op: 'remove-block', id: callout.id}]
  withFieldCanvas({schema: nestedSchema, doc, rules: nestedRules}, (id) => {
    assert.equal(canvasLocked(id, 'body', {doc, ops: remove}), true, 'a valid key reaches the nested rule')
    assert.equal(canvasLocked(id, 'body', {doc: {body: {blocks: [malformed]}}, ops: remove}), true, 'an unparseable key refuses removal')
    assert.equal(canvasLocked(id, 'body', {doc: {body: {blocks: []}}, ops: [{op: 'append-block', block: malformed}]}), true, 'an unparseable key refuses insertion')
  })
})

test('schema visibleWhen on canvas objects allows edits while configured hidden rules still apply', () => {
  const visibleWhen: Condition = {scope: 'parent', field: 'mode', operator: 'eq', value: 'expanded'}
  const conditionalCaption = {...caption, visibleWhen}
  const items: Field = {name: 'items', type: 'arrayOf', of: {name: 'item', type: 'composite', visibleWhen}}
  const conditionalSchema = {...schema, fields: [{...schema.fields[0]!, blocks: {
    of: [{name: 'callout', fields: [conditionalCaption, items]}],
    inline: [{name: 'chip', fields: [conditionalCaption]}],
  }}]}
  const admin = known('administrator')
  const blockWithItems = {...callout, items: [{_type: 'item', _key: 'k1'}]}
  for (const [block, path] of [[blockWithItems, 'post.body.callout.caption'], [paragraph, 'post.body.chip.caption']] as const) {
    const doc = {body: {blocks: [block]}}
    const empty = {body: {blocks: []}}
    const append = [{op: 'append-block', block}]
    const remove = [{op: 'remove-block', id: block.id}]
    const body = {schema: conditionalSchema, doc, rules: undefined}
    withFieldCanvas(body, (id) => {
      assert.equal(canvasLocked(id, 'body', {doc: empty, ops: append}), false, `${path} allows insertion`)
      assert.equal(canvasLocked(id, 'body', {doc, ops: remove}), false, `${path} allows removal`)
      assert.equal(checksCanvasBatch(id, 'body'), false)
    }, 'administrator')
    assert.equal(canvasAccess(admin, body), 'editable')

    const restricted = {...body, rules: {[path]: {hidden: notAdmin}}}
    withFieldCanvas(restricted, (id) => {
      assert.equal(checksCanvasBatch(id, 'body'), true)
      assert.equal(canvasLocked(id, 'body', {doc: empty, ops: append}), false)
      assert.equal(canvasLocked(id, 'body', {doc, ops: remove}), false)
    }, 'administrator')
    withFieldCanvas(restricted, (id) => {
      assert.equal(canvasLocked(id, 'body', {doc: empty, ops: append}), true)
      assert.equal(canvasLocked(id, 'body', {doc, ops: remove}), true)
    })
  }
})

const href = {name: 'href', type: 'url'}
const annotations = {
  'blocks.annotations': {annotations: [{name: 'link', type: 'composite', fields: [{...href, readOnly: true}]}]},
  'blocks.marks.annotations': {marks: {annotations: [{
    name: 'link', type: 'composite', fieldsets: [{name: 'destination', readOnly: true}], fields: [{...href, fieldset: 'destination'}],
  }]}},
}
for (const [path, blocks] of Object.entries(annotations)) {
  test(`schema readOnly in ${path} protects canvas annotations`, () => {
    const [field] = withFieldsetLocks([{...schema.fields[0]!, blocks}])
    const annotationSchema = {...schema, fields: [field!]}
    const linked = {id: 'p', type: 'paragraph', content: [{type: 'link', href: 'https://example.com', children: [{type: 'text', value: 'Example'}]}]}
    const doc = {body: {blocks: [linked]}}
    const empty = {body: {blocks: []}}
    const body = {schema: annotationSchema, doc: empty, rules: undefined}
    withFieldCanvas(body, (id) => {
      assert.equal(checksCanvasBatch(id, 'body'), true)
      assert.equal(canvasLocked(id, 'body', {doc, ops: [{op: 'remove-block', id: linked.id}]}), true)
      assert.equal(canvasLocked(id, 'body', {doc: empty, ops: [{op: 'append-block', block: linked}]}), true)
    }, 'administrator')
    const admin = known('administrator')
    assert.equal(canvasObjectsReadOnly(schema.name, field!, doc, admin, undefined), true)
    assert.equal(canvasObjectsReadOnly(schema.name, field!, empty, admin, undefined), false)
    assert.equal(canvasAccess(admin, body), 'readOnly')
  })
}
