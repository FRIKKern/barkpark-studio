// A write into an array item is judged by the item's own member (conditions.ts pathReadOnly).
// An array that takes several member types has `of` as a list of members, not one member with
// `fields`: the save, a replay of kept edits and the Presentation page all ask pathReadOnly, so a
// read-only or role-locked field inside such an item must be refused there, whatever the shape.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Field} from './data.ts'
import {pathReadOnly, type FieldConditions} from './conditions.ts'
import {known, mint} from './persons.fixture.ts'
import {keepLocked, type PasteContext} from './paste-locked.ts'

const editor = mint({email: 'e@example.com', name: 'E', userId: 'u1', role: 'member', canWrite: true})
const admin = mint({email: 'a@example.com', name: 'A', userId: 'u2', role: 'admin', canWrite: true})
const notAdmin = ({currentUser}: {currentUser: {roles: {name: string}[]} | null}) => !currentUser?.roles.some((r) => r.name === 'administrator')

const quote: Field = {name: 'quote', type: 'composite', fields: [{name: 'text', type: 'string'}, {name: 'by', type: 'string'}]}
const note: Field = {name: 'note', type: 'composite', fields: [{name: 'text', type: 'string', readOnly: true}, {name: 'lock', type: 'string'}]}
const parts = {name: 'parts', type: 'arrayOf', of: [quote, note] as unknown as Field} as Field
const fields: Field[] = [{name: 'title', type: 'string'}, parts]
const doc = {
  title: 'T',
  parts: [
    {_key: 'q', _type: 'quote', text: 'Q', by: 'B'},
    {_key: 'n', _type: 'note', text: 'N', lock: 'L'},
    {_key: 'x', _type: 'gone', text: 'X', lock: 'L'},
    {_key: 'u', text: 'U', lock: 'L'},
  ],
}
const at = (key: string, name: string) => `parts[_key=="${key}"].${name}`
const ro = (path: string, rules: Record<string, FieldConditions> = {}, who = editor, d: Record<string, unknown> = doc, f = fields) => pathReadOnly('post', f, d, who, rules, path)

test("several members: a field the item's member marks read-only is refused; the same name in another member is not", () => {
  assert.equal(ro(at('n', 'text')), true, "note's text is read-only")
  assert.equal(ro(at('q', 'text')), false, "quote's text is not")
  assert.equal(ro(at('n', 'lock')), false)
})

test('several members: a role rule on a member field is refused for the person it locks, open for the one it does not', () => {
  const rules = {'post.parts.lock': {readOnly: notAdmin}}
  assert.equal(ro(at('n', 'lock'), rules), true)
  assert.equal(ro(at('n', 'lock'), rules, admin), false)
  assert.equal(ro(at('q', 'by'), {'post.parts.by': {readOnly: true}}), true)
})

test('an item whose _type names no member, or has none: refused when any member locks the field', () => {
  for (const key of ['x', 'u']) {
    assert.equal(ro(at(key, 'text')), true, `${key}: note's text is read-only`)
    assert.equal(ro(at(key, 'lock'), {'post.parts.lock': {readOnly: notAdmin}}), true, `${key}: role-locked`)
    assert.equal(ro(at(key, 'by')), false, `${key}: nobody locks by`)
  }
})

test("a field the item's member does not declare is judged by the members that do", () => {
  // A quote has no `lock`; a write of one to it (or to an item re-typed by an earlier write) still meets the rule.
  assert.equal(ro(at('q', 'lock'), {'post.parts.lock': {readOnly: notAdmin}}), true)
  assert.equal(ro(at('q', 'lock')), false)
})

test('a member marked read-only keeps all its item holds', () => {
  const frozen = {...note, readOnly: true} as Field
  const f = [{...parts, of: [quote, frozen] as unknown as Field}]
  assert.equal(ro(at('n', 'lock'), {}, editor, doc, f), true)
  assert.equal(ro(`parts[_key=="n"]`, {}, editor, doc, f), true)
  assert.equal(ro(at('q', 'by'), {}, editor, doc, f), false)
})

test('nested: a multi-member array inside a member of a multi-member array', () => {
  const inner = {name: 'rows', type: 'arrayOf', of: [quote, note] as unknown as Field} as Field
  const section: Field = {name: 'section', type: 'composite', fields: [{name: 'heading', type: 'string'}, inner]}
  const f = [{...parts, of: [quote, section] as unknown as Field}]
  const d = {parts: [{_key: 's', _type: 'section', rows: [{_key: 'r', _type: 'note', text: 'N'}, {_key: 'r2', _type: 'quote', text: 'Q'}]}]}
  assert.equal(ro(`parts[_key=="s"].rows[_key=="r"].text`, {}, editor, d, f), true)
  assert.equal(ro(`parts[_key=="s"].rows[_key=="r2"].text`, {}, editor, d, f), false)
  assert.equal(ro(`parts[_key=="s"].rows[_key=="r2"].lock`, {'post.parts.rows.lock': {readOnly: notAdmin}}, editor, d, f), true)
})

test('one member, as a list or not, is the old single-member array', () => {
  const links = (member: unknown) => [{name: 'links', type: 'arrayOf', of: member as Field} as Field]
  const link: Field = {name: 'link', type: 'composite', fields: [{name: 'url', type: 'string', readOnly: true}, {name: 'title', type: 'string'}]}
  const d = {links: [{_key: 'l', url: 'u', title: 't'}]}
  for (const member of [link, [link]]) {
    assert.equal(ro(`links[_key=="l"].url`, {}, editor, d, links(member)), true)
    assert.equal(ro(`links[_key=="l"].title`, {}, editor, d, links(member)), false)
  }
})

test("re-typing or re-keying an item is refused while it holds a locked value; an item holding none may be re-typed", () => {
  assert.equal(ro(`parts[_key=="n"]._type`), true, "note n holds the read-only text")
  assert.equal(ro(`parts[_key=="n"]._key`), true)
  assert.equal(ro(`parts[_key=="q"]._type`), false)
  assert.equal(ro(`parts[_key=="q"]._type`, {'post.parts.by': {readOnly: notAdmin}}), true, "quote q holds the role-locked by")
  assert.equal(ro(`parts[_key=="q"]._type`, {'post.parts.by': {readOnly: notAdmin}}, admin), false)
})

test('paste judges an item by the same member pathReadOnly does', () => {
  const c = (rules: Record<string, FieldConditions> = {}): PasteContext => ({type: 'post', doc, user: known('editor'), rules})
  // No _type, or one no member has: every member's locks hold.
  assert.deepEqual(keepLocked(parts, 'parts', [{_key: 'u', text: 'HACK'}], doc.parts.filter((i) => i._key === 'u'), c()), [{_key: 'u', text: 'U'}])
  assert.deepEqual(keepLocked(parts, 'parts', [{_key: 'x', _type: 'gone', text: 'HACK', lock: 'L2'}], doc.parts.filter((i) => i._key === 'x'), c({'post.parts.lock': {readOnly: notAdmin}})), [{_key: 'x', _type: 'gone', text: 'X', lock: 'L'}])
  // A field the item's member does not declare.
  assert.deepEqual(keepLocked(parts, 'parts', [{_key: 'q', _type: 'quote', lock: 'HACK'}], [{_key: 'q', _type: 'quote'}], c({'post.parts.lock': {readOnly: notAdmin}})), [{_key: 'q', _type: 'quote'}])
  // A paste that removes an untyped item holding a locked value leaves it.
  assert.deepEqual(keepLocked(parts, 'parts', [], doc.parts.filter((i) => i._key === 'u'), c()), [{_key: 'u', text: 'U', lock: 'L'}])
  // A read-only member keeps its item whole.
  const frozen = {...parts, of: [quote, {...note, readOnly: true}] as unknown as Field} as Field
  const n = doc.parts.filter((i) => i._key === 'n')
  assert.deepEqual(keepLocked(frozen, 'parts', [{_key: 'n', _type: 'note', text: 'N', lock: 'HACK'}], n, c()), n)
  // Nothing locked: the paste is what was copied.
  assert.deepEqual(keepLocked(parts, 'parts', [{_key: 'q', _type: 'quote', text: 'Q2'}], [{_key: 'q', _type: 'quote', text: 'Q'}], c()), [{_key: 'q', _type: 'quote', text: 'Q2'}])
})
