// #1650: a write of a whole array, item or object (the form's, a replay of kept edits, undo, the
// Presentation page) is judged by every value under it, compared with the stored one: a locked
// value it changes, adds or removes refuses it; one it leaves as it was does not. The save asks
// through the pane's FieldLock (form-lock.ts paneFieldLock, doc-lock.ts fieldLocked).
import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Field, Schema} from './data.ts'
import type {FieldConditions, Person} from './conditions.ts'
import {known} from './persons.fixture.ts'
import {paneFieldLock} from './form-lock.ts'
import {fieldLocked, hideDoc, putBackKept, showDoc} from './doc-lock.ts'
import {newMemberItem} from './array-members.ts'
import {writeChangesLocked} from './conditions.ts'

const editor = known('editor')
const admin = known('administrator')
const notAdmin: FieldConditions['readOnly'] = ({currentUser}) => !currentUser?.roles.some((r) => r.name === 'administrator')

const quote: Field = {name: 'quote', type: 'composite', fields: [{name: 'text', type: 'string'}, {name: 'by', type: 'string'}]}
const note: Field = {name: 'note', type: 'composite', fields: [{name: 'text', type: 'string', readOnly: true}, {name: 'lock', type: 'string'}], initialValue: {text: 'Start'}}
const link: Field = {name: 'link', type: 'composite', fields: [{name: 'url', type: 'string', readOnly: true}, {name: 'title', type: 'string'}]}
const post = {
  name: 'post',
  title: 'Post',
  fields: [
    {name: 'title', type: 'string'},
    {name: 'parts', type: 'arrayOf', of: [quote, note]},
    {name: 'card', type: 'composite', fields: [{name: 'heading', type: 'string'}, {name: 'links', type: 'arrayOf', of: link}]},
  ],
} as unknown as Schema
const doc = {
  _id: 'p1',
  title: 'T',
  parts: [
    {_key: 'q', _type: 'quote', text: 'Q', by: 'B'},
    {_key: 'n', _type: 'note', text: 'N', lock: 'L'},
    {_key: 'x', _type: 'gone', text: 'X'},
  ],
  card: {heading: 'H', links: [{_key: 'l', url: 'https://a.example', title: 'A'}]},
}
type Doc = typeof doc

/** The pane shows `doc` to `who` with `rules`; `locked(path, value)` is what the save asks of a write. */
function pane(who: Person = editor, rules: Record<string, FieldConditions> = {}) {
  const id = `p-${Math.random()}`
  const key = {}
  showDoc(id, key, false, paneFieldLock(() => ({schema: post, doc, rules, canvas: 'editable'}), who, () => {}))
  return {id, locked: (path: string, value: unknown) => fieldLocked(id, path, {value}), done: () => hideDoc(id, key)}
}
const parts = (f: (p: Doc['parts']) => unknown[]) => f(structuredClone(doc.parts))
const set = <T extends object>(o: T, patch: Partial<T>) => ({...o, ...patch})

test('a whole-array write: a changed read-only value inside refuses it; the same array with other changes passes', () => {
  const p = pane()
  assert.equal(p.locked('parts', parts((l) => l.map((i) => (i._key === 'n' ? set(i, {text: 'HACK'}) : i)))), true)
  assert.equal(p.locked('parts', parts((l) => l.map((i) => (i._key === 'q' ? set(i, {text: 'Q2'}) : i)))), false, "quote's text is open")
  assert.equal(p.locked('parts', parts((l) => [...l].reverse())), false, 'a move changes no value')
  assert.equal(p.locked('parts', doc.parts), false)
  p.done()
})

test('a whole-array write: a role-locked value is refused for the role it locks, open for another', () => {
  const rules = {'post.parts.lock': {readOnly: notAdmin}}
  const next = parts((l) => l.map((i) => (i._key === 'n' ? set(i, {lock: 'L2'}) : i)))
  const e = pane(editor, rules)
  const a = pane(admin, rules)
  assert.equal(e.locked('parts', next), true)
  assert.equal(a.locked('parts', next), false)
  e.done()
  a.done()
})

test('a whole-item write: changing, re-typing or emptying an item with a locked value is refused', () => {
  const p = pane()
  assert.equal(p.locked('parts[_key=="n"]', {_key: 'n', _type: 'note', text: 'HACK', lock: 'L'}), true)
  assert.equal(p.locked('parts[_key=="n"]', {_key: 'n', _type: 'quote', text: 'HACK', lock: 'L'}), true, 're-typed')
  assert.equal(p.locked('parts[_key=="n"]', {_key: 'n', _type: 'note', lock: 'L'}), true, 'text removed')
  assert.equal(p.locked('parts[_key=="n"]', {_key: 'n', _type: 'note', text: 'N', lock: 'L2'}), false, 'lock is open; text unchanged')
  p.done()
})

test('an item whose _type names no member is judged by every member', () => {
  const p = pane()
  assert.equal(p.locked('parts', parts((l) => l.map((i) => (i._key === 'x' ? set(i, {text: 'HACK'}) : i)))), true)
  p.done()
})

test('an added item may hold its member initialValue in a locked field, and nothing else there', () => {
  const p = pane()
  assert.equal(p.locked('parts', [...doc.parts, {_key: 'new', _type: 'note', text: 'Start'}]), false, 'as the form adds a note')
  assert.equal(p.locked('parts', [...doc.parts, {_key: 'new', _type: 'note', text: 'Start', lock: 'mine'}]), false)
  assert.equal(p.locked('parts', [...doc.parts, {_key: 'new', _type: 'note', text: 'Forged'}]), true)
  assert.equal(p.locked('parts', [...doc.parts, {_key: 'new', _type: 'quote', text: 'Free'}]), false)
  p.done()
})

test('as in Sanity: removing or duplicating a whole item holding a locked value passes; changing that value in place does not', () => {
  const rules = {'post.parts.lock': {readOnly: notAdmin}}
  const p = pane(editor, rules)
  const n = doc.parts.find((i) => i._key === 'n')!
  assert.equal(p.locked('parts', doc.parts.filter((i) => i._key !== 'n')), false, 'remove')
  assert.equal(p.locked('parts', doc.parts.filter((i) => i._key !== 'q')), false)
  assert.equal(p.locked('parts', [...doc.parts, {...n, _key: 'n2'}]), false, 'duplicate')
  assert.equal(p.locked('card', {...doc.card, links: [...doc.card.links, {...doc.card.links[0]!, _key: 'l2'}]}), false, 'duplicate, nested')
  assert.equal(p.locked('parts', doc.parts.map((i) => (i._key === 'n' ? {...i, lock: 'L2'} : i))), true, 'role-locked value changed in place')
  assert.equal(p.locked('parts', doc.parts.map((i) => (i._key === 'n' ? {...i, text: 'HACK'} : i))), true, 'read-only value changed in place')
  assert.equal(p.locked('parts', [...doc.parts, {...n, _key: 'n2', lock: 'forged'}]), true, 'a duplicate that changes a locked value is a new value')
  assert.equal(p.locked('parts', [...doc.parts.filter((i) => i._key !== 'n'), {...n, _key: 'n2', text: 'HACK'}]), true, 'removed and re-added with a new value')
  p.done()
})

test('an item whose member is read-only as a whole is neither removed nor duplicated', () => {
  const frozen = {...post, fields: post.fields.map((f) => (f.name === 'parts' ? {...f, of: [quote, {...note, readOnly: true}]} : f))} as unknown as Schema
  const id = `f-${Math.random()}`
  const key = {}
  showDoc(id, key, false, paneFieldLock(() => ({schema: frozen, doc, rules: {}, canvas: 'editable'}), editor, () => {}))
  const n = doc.parts.find((i) => i._key === 'n')!
  assert.equal(fieldLocked(id, 'parts', {value: doc.parts.filter((i) => i._key !== 'n')}), true)
  assert.equal(fieldLocked(id, 'parts', {value: [...doc.parts, {...n, _key: 'n2'}]}), true)
  assert.equal(fieldLocked(id, 'parts', {value: doc.parts.filter((i) => i._key !== 'q')}), false)
  hideDoc(id, key)
})

test('nested: an object holding an array, written whole', () => {
  const p = pane()
  assert.equal(p.locked('card', {...doc.card, links: [{_key: 'l', url: 'https://evil.example', title: 'A'}]}), true)
  assert.equal(p.locked('card.links', [{_key: 'l', url: 'https://evil.example', title: 'A'}]), true)
  assert.equal(p.locked('card', {...doc.card, heading: 'H2', links: [{_key: 'l', url: 'https://a.example', title: 'A2'}]}), false)
  p.done()
})

test('a value given as a function of the value there is judged by what it returns', () => {
  const p = pane()
  assert.equal(p.locked('parts', (was: Doc['parts']) => was.map((i) => (i._key === 'n' ? set(i, {text: 'HACK'}) : i))), true)
  assert.equal(p.locked('parts', (was: Doc['parts']) => was), false)
  p.done()
})

test('a replay of kept edits puts back only what changes no locked value', () => {
  const p = pane()
  const put: string[] = []
  const refused = putBackKept(p.id, [['parts', parts((l) => l.map((i) => (i._key === 'n' ? set(i, {text: 'HACK'}) : i)))], ['title', 'T2']], (f) => void put.push(f))
  assert.deepEqual(refused, ['parts'])
  assert.deepEqual(put, ['title'])
  // A put its own gate refuses (false) is refused too, and kept.
  assert.deepEqual(putBackKept(p.id, [['title', 'T3']], () => false), ['title'])
  p.done()
})

// Review of #1656: keys repeated or missing, and a value a rule locks once it is set.
const links = (rules: Record<string, FieldConditions>, stored: unknown[], who: Person = editor) => {
  const schema = {name: 'post', title: 'Post', fields: [{name: 'links', type: 'arrayOf', of: {type: 'composite', fields: [{name: 'title', type: 'string'}, {name: 'url', type: 'string'}, {name: 'status', type: 'string'}]}}]} as unknown as Schema
  const id = `l-${Math.random()}`
  const key = {}
  showDoc(id, key, false, paneFieldLock(() => ({schema, doc: {_id: id, links: stored}, rules, canvas: 'editable'}), who, () => {}))
  return {locked: (value: unknown) => fieldLocked(id, 'links', {value}), done: () => hideDoc(id, key)}
}
const a = {_key: 'a', title: 'A', url: 'https://a.example'}

test('a repeated _key hides nothing: each item is compared with its own pair', () => {
  const l = links({'post.links.url': {readOnly: true}}, [a])
  assert.equal(l.locked([a, {...a, url: 'https://evil.example'}]), true, 'a second a holding a forged url')
  assert.equal(l.locked([a, {...a, url: 'https://a.example'}]), false, 'a copy, its key repeated: a duplicate')
  l.done()
  const twice = links({'post.links.url': {readOnly: true}}, [a, {...a, url: 'https://b.example'}])
  assert.equal(twice.locked([a, {...a, url: 'https://evil.example'}]), true, 'the stored second a')
  assert.equal(twice.locked([a, {...a, url: 'https://b.example', title: 'B'}]), false)
  twice.done()
})

test('items without a _key are judged as themselves, their parent values too, and a literal mark key collides with none', () => {
  const approved = {'post.links.url': {readOnly: ({parent}: {parent?: Record<string, unknown>}) => parent?.status === 'approved'}} as unknown as Record<string, FieldConditions>
  const l = links(approved, [{status: 'approved', url: 'U'}, {status: 'draft', url: 'D'}])
  assert.equal(l.locked([{status: 'approved', url: 'HACK'}, {status: 'draft', url: 'D'}]), true)
  assert.equal(l.locked([{status: 'approved', url: 'U'}, {status: 'draft', url: 'D2'}]), false)
  l.done()
  const marked = links({'post.links.url': {readOnly: true}}, [{url: 'U'}, {_key: '#0', url: 'K'}])
  assert.equal(marked.locked([{url: 'U'}, {_key: '#0', url: 'HACK'}]), true)
  marked.done()
})

test('a value a rule locks once it is set may be set, as by path; then not changed', () => {
  const once = {'post.links.url': {readOnly: ({value}: {value?: unknown}) => !!value}} as unknown as Record<string, FieldConditions>
  const l = links(once, [{_key: 'a', title: 'A'}])
  assert.equal(l.locked([{_key: 'a', title: 'A', url: 'https://set.example'}]), false)
  l.done()
  const set = links(once, [a])
  assert.equal(set.locked([{...a, url: 'https://evil.example'}]), true)
  set.done()
})

test('an added item whose start holds a list of objects with a locked field passes, its keys fresh (#1682)', () => {
  const row = {name: 'row', type: 'object', initialValue: {cells: [{label: 'x'}]}, fields: [{name: 'cells', type: 'array', of: [{type: 'object', fields: [{name: 'label', type: 'string', readOnly: true}]}]}]} as unknown as Field
  const fields = [{name: 'rows', type: 'array', of: [row]}] as unknown as Field[]
  const added = newMemberItem(row, 'k1')
  assert.equal(writeChangesLocked('grid', fields, {}, editor, {}, 'rows', [added]), false)
  // A start's value changed on the way in is still refused.
  const forged = {...added, cells: (added.cells as Record<string, unknown>[]).map((c) => ({...c, label: 'y'}))}
  assert.equal(writeChangesLocked('grid', fields, {}, editor, {}, 'rows', [forged]), true)
})

test('an added item whose start holds "$today" in a read-only field passes, resolved in the workspace zone (task-4a676e4c83835f8f)', () => {
  const rad = {name: 'rad', type: 'object', initialValue: {dato: '$today'}, fields: [{name: 'dato', type: 'date', readOnly: true}]} as unknown as Field
  const fields = [{name: 'rader', type: 'array', of: [rad]}] as unknown as Field[]
  // A zone on another date than UTC's at this hour, so a check that read UTC goes red.
  const zone = new Date().getUTCHours() >= 10 ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago'
  // As the form's Add item makes it (ObjectArrayInput): today's date, not the token.
  const added = newMemberItem(rad, 'k1', zone)
  assert.notEqual(added.dato, '$today')
  assert.equal(writeChangesLocked('dag', fields, {}, editor, {}, 'rader', [added], undefined, zone), false)
  // Another date in the locked field is still refused.
  assert.equal(writeChangesLocked('dag', fields, {}, editor, {}, 'rader', [{...added, dato: '1999-01-01'}], undefined, zone), true)
})
