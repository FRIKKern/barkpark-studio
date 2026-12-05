// Sanity's fieldset `readOnly` (true, or here the same condition shape a field's readOnly takes):
// every field in the fieldset is read-only with it. The schema read folds it into each member
// field (conditions.ts withFieldsetLocks), so the form, paste and the save, which all ask
// pathReadOnly, refuse a write into such a field as they do one into a read-only field.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Field} from './data.ts'
import {pathReadOnly, withFieldsetLocks} from './conditions.ts'
import {mint} from './persons.fixture.ts'

const editor = mint({email: 'e@example.com', name: 'E', userId: 'u1', role: 'member', canWrite: true})

test('a field in a read-only fieldset is read-only; one outside it is not', () => {
  const fields = withFieldsetLocks([{name: 'title', type: 'string'}, {name: 'sku', type: 'string', fieldset: 'meta'}, {name: 'at', type: 'time', fieldset: 'meta'}], [{name: 'meta', readOnly: true}])
  const doc = {title: 'T', sku: 'S', at: '10:00'}
  assert.equal(pathReadOnly('post', fields, doc, editor, undefined, 'sku'), true)
  assert.equal(pathReadOnly('post', fields, doc, editor, undefined, 'at'), true)
  assert.equal(pathReadOnly('post', fields, doc, editor, undefined, 'title'), false)
})

test('a fieldset readOnly condition locks its fields while it holds, read where the fields sit', () => {
  const seo: Field = {name: 'seo', type: 'composite', fieldsets: [{name: 'adv', readOnly: {field: 'frozen', operator: 'eq', value: true, scope: 'parent'}}], fields: [{name: 'frozen', type: 'boolean'}, {name: 'canonical', type: 'url', fieldset: 'adv'}]}
  const fields = withFieldsetLocks([seo])
  assert.equal(pathReadOnly('post', fields, {seo: {frozen: true, canonical: 'x'}}, editor, undefined, 'seo.canonical'), true)
  assert.equal(pathReadOnly('post', fields, {seo: {frozen: false, canonical: 'x'}}, editor, undefined, 'seo.canonical'), false)
  assert.equal(pathReadOnly('post', fields, {seo: {frozen: true}}, editor, undefined, 'seo.frozen'), false)
})

test('an array member\'s fieldsets lock the fields of its items', () => {
  const card: Field = {name: 'card', type: 'composite', fieldsets: [{name: 'locked', readOnly: true}], fields: [{name: 'label', type: 'string'}, {name: 'code', type: 'string', fieldset: 'locked'}]}
  const fields = withFieldsetLocks([{name: 'cards', type: 'arrayOf', of: [card, {...card, name: 'other'}] as unknown as Field} as Field])
  const doc = {cards: [{_key: 'a', _type: 'card', label: 'L', code: 'C'}]}
  assert.equal(pathReadOnly('post', fields, doc, editor, undefined, 'cards[_key=="a"].code'), true)
  assert.equal(pathReadOnly('post', fields, doc, editor, undefined, 'cards[_key=="a"].label'), false)
})

test('a field keeps its own readOnly: either one locks it', () => {
  const when = {field: 'status', operator: 'eq', value: 'done'}
  const [own, both, set] = withFieldsetLocks(
    [{name: 'a', type: 'string', readOnly: true, fieldset: 'f'}, {name: 'b', type: 'string', readOnly: {field: 'kind', operator: 'eq', value: 'x'}, fieldset: 'f'}, {name: 'c', type: 'string', fieldset: 'f'}],
    [{name: 'f', readOnly: when}],
  )
  assert.equal(own!.readOnly, true)
  assert.deepEqual(set!.readOnly, when)
  for (const [doc, locked] of [[{status: 'done'}, true], [{kind: 'x'}, true], [{}, false]] as const)
    assert.equal(pathReadOnly('post', [both!], doc, editor, undefined, 'b'), locked)
  // A fieldset that is not read-only, or names no field, changes nothing.
  const plain: Field[] = [{name: 'd', type: 'string', fieldset: 'g'}]
  assert.deepEqual(withFieldsetLocks(plain, [{name: 'g', readOnly: false}]), plain)
})

test('a rich-text block or annotation type\'s fieldsets lock its fields too', () => {
  const body = {name: 'body', type: 'richText', blocks: {annotations: [{name: 'link', type: 'object', fieldsets: [{name: 'tech', readOnly: true}], fields: [{name: 'href', type: 'url'}, {name: 'rel', type: 'string', fieldset: 'tech'}]}], options: {note: 'kept'}}} as unknown as Field
  const [folded] = withFieldsetLocks([body])
  const link = (folded!.blocks as {annotations: Field[]}).annotations[0]!
  assert.equal(link.fields!.find((f) => f.name === 'rel')!.readOnly, true)
  assert.equal(link.fields!.find((f) => f.name === 'href')!.readOnly, undefined)
  assert.deepEqual((folded!.blocks as {options: unknown}).options, {note: 'kept'})
})
