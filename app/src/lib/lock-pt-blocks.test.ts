// #1651: a Portable Text object (a custom block, an inline object, an annotation) is judged as its
// dialog shows it (pt-value.ts dialogFields), at the dialog's path `<field>.<type>.<sub>`, as paste
// judges it: a write by path into it, or of the whole block or field, may not change a field of it
// that is read-only for this person.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Schema} from './data.ts'
import type {FieldConditions, Person} from './conditions.ts'
import {known} from './persons.fixture.ts'
import {paneFieldLock} from './form-lock.ts'
import {fieldLocked, hideDoc, showDoc} from './doc-lock.ts'
import type {SchemaLike} from './pt-value.ts'

const editor = known('editor')
const admin = known('administrator')
const notAdmin: FieldConditions['readOnly'] = ({currentUser}) => !currentUser?.roles.some((r) => r.name === 'administrator')

const post = {
  name: 'post',
  title: 'Post',
  fields: [
    {name: 'title', type: 'string'},
    {
      name: 'body',
      type: 'richText',
      format: 'portableText',
      blocks: {
        of: [{name: 'callout', fields: [{name: 'tone', type: 'string', readOnly: true}, {name: 'text', type: 'string'}]}, {name: 'quoteRef'}],
        inline: [{name: 'mention', fields: [{name: 'who', type: 'string'}]}],
        annotations: [{name: 'link', fields: [{name: 'href', type: 'url'}]}],
      },
    },
  ],
} as unknown as Schema
const quoteRef: SchemaLike = {name: 'quoteRef', kind: 'object', fields: [{name: 'source', type: 'string', readOnly: true} as never, {name: 'note', type: 'string'} as never]}
const span = (k: string, text: string, marks: string[] = []) => ({_key: k, _type: 'span', text, marks})
const doc = {
  _id: 'p1',
  title: 'T',
  body: [
    {_key: 'c', _type: 'callout', tone: 'info', text: 'Hi'},
    {_key: 'q', _type: 'quoteRef', source: 'S', note: 'N'},
    {_key: 'b', _type: 'block', style: 'normal', markDefs: [{_key: 'm', _type: 'link', href: 'https://a.example'}], children: [span('s1', 'See ', ['m']), {_key: 'i', _type: 'mention', who: 'Ann'}, span('s2', '.')]},
  ],
}
type Body = typeof doc.body

function pane(who: Person = editor, rules: Record<string, FieldConditions> = {}, loaded = true) {
  const schemas = loaded ? [quoteRef] : undefined
  const id = `pt-${Math.random()}`
  const key = {}
  showDoc(id, key, false, paneFieldLock(() => ({schema: post, doc, rules, canvas: 'editable', schemas}), who, () => {}))
  return {set: (path: string, value: unknown) => fieldLocked(id, path, {value}), done: () => hideDoc(id, key)}
}
const body = (f: (b: Body) => unknown[]) => f(structuredClone(doc.body))

test("a custom block's read-only field: refused by path, by the whole block, by the whole field; its open field is not", () => {
  const p = pane()
  assert.equal(p.set('body[_key=="c"].tone', 'warn'), true)
  assert.equal(p.set('body[_key=="c"]', {...doc.body[0], tone: 'warn'}), true)
  assert.equal(p.set('body', body((b) => b.map((x) => (x._key === 'c' ? {...x, tone: 'warn'} : x)))), true)
  assert.equal(p.set('body[_key=="c"].text', 'Hello'), false)
  assert.equal(p.set('body', body((b) => b.map((x) => (x._key === 'c' ? {...x, text: 'Hello'} : x)))), false)
  p.done()
})

test('a role rule at the dialog path `<field>.<type>.<sub>` locks it for the role it locks', () => {
  const rules = {'post.body.callout.text': {readOnly: notAdmin}}
  const e = pane(editor, rules)
  const a = pane(admin, rules)
  assert.equal(e.set('body[_key=="c"].text', 'Hello'), true)
  assert.equal(a.set('body[_key=="c"].text', 'Hello'), false)
  e.done()
  a.done()
})

test('a block of a named type is judged by the schemas; not loaded, it is refused, never guessed', () => {
  const p = pane()
  assert.equal(p.set('body[_key=="q"].source', 'X'), true)
  assert.equal(p.set('body[_key=="q"].note', 'N2'), false)
  p.done()
  const loading = pane(editor, {}, false)
  assert.equal(loading.set('body[_key=="q"].note', 'N2'), true)
  assert.equal(loading.set('body[_key=="c"].text', 'Hello'), false, 'a declared type needs no schemas')
  loading.done()
})

test('inline objects and annotations in a text block; its spans are the field’s', () => {
  const rules = {'post.body.mention.who': {readOnly: notAdmin}, 'post.body.link.href': {readOnly: notAdmin}}
  const p = pane(editor, rules)
  assert.equal(p.set('body[_key=="b"].children[_key=="i"].who', 'Bob'), true)
  assert.equal(p.set('body[_key=="b"].markDefs[_key=="m"].href', 'https://evil.example'), true)
  assert.equal(p.set('body[_key=="b"]', {...doc.body[2], markDefs: [{_key: 'm', _type: 'link', href: 'https://evil.example'}]}), true)
  assert.equal(p.set('body[_key=="b"].children[_key=="s1"].text', 'Look '), false)
  assert.equal(p.set('body[_key=="b"]', {...doc.body[2], children: [span('s1', 'Look ', ['m']), doc.body[2]!.children![1], span('s2', '!')]}), false, 'typing in the text')
  p.done()
})

test('removing or re-typing a block that holds a locked value is refused; one holding none may go', () => {
  const p = pane()
  assert.equal(p.set('body', body((b) => b.filter((x) => x._key !== 'c'))), true)
  assert.equal(p.set('body[_key=="c"]._type', 'quoteRef'), true)
  assert.equal(p.set('body', body((b) => b.filter((x) => x._key !== 'b'))), false)
  p.done()
})

test('a new block may not bring a value into a locked field', () => {
  const p = pane()
  assert.equal(p.set('body', [...doc.body, {_key: 'n', _type: 'callout', text: 'New'}]), false)
  assert.equal(p.set('body', [...doc.body, {_key: 'n', _type: 'callout', tone: 'forged', text: 'New'}]), true)
  p.done()
})
