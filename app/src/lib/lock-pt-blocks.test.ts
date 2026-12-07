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

test('a named annotation locks its read-only field on both keyed and block writes', (t) => {
  const field = {name: 'body', type: 'richText', format: 'portableText', blocks: {annotations: [{name: 'internalRef'}]}}
  const schema: Schema = {...post, fields: [field]}
  const annotation = {_key: 'r', _type: 'internalRef', ref: {_type: 'reference', _ref: 'page-original'}, label: 'Original'}
  const block = {_key: 'b', _type: 'block', markDefs: [annotation], children: [span('s', 'See page', ['r'])]}
  const doc = {_id: 'named-annotation', body: [block]}
  let schemas: SchemaLike[] | undefined = [{name: 'internalRef', kind: 'object', fields: [{name: 'ref', type: 'reference', readOnly: true}, {name: 'label', type: 'string'}]}]
  const key = {}
  showDoc(doc._id, key, false, paneFieldLock(() => ({schema, doc, rules: undefined, canvas: 'editable', schemas}), editor, () => {}))
  t.after(() => hideDoc(doc._id, key))
  const set = (path: string, value: unknown) => fieldLocked(doc._id, path, {value})
  const ref = {_type: 'reference', _ref: 'page-other'}
  assert.equal(set('body[_key=="b"].markDefs[_key=="r"].ref', ref), true)
  assert.equal(set('body[_key=="b"]', {...block, markDefs: [{...annotation, ref}]}), true)
  assert.equal(set('body[_key=="b"].markDefs[_key=="r"].label', 'Updated'), false)
  assert.equal(set('body[_key=="b"]', {...block, markDefs: [{...annotation, label: 'Updated'}]}), false)
  schemas = undefined
  assert.equal(set('body[_key=="b"].markDefs[_key=="r"].label', 'Updated'), true)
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

test('re-typing a block that holds a locked value is refused; removing a whole block passes, as in Sanity', () => {
  const p = pane()
  assert.equal(p.set('body', body((b) => b.filter((x) => x._key !== 'c'))), false)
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

// Review of #1659: ordinary editing stays open; tables, whole blocks, types and odd keys are judged.
const locks = {'post.body.mention.who': {readOnly: notAdmin}, 'post.body.link.href': {readOnly: notAdmin}}
const para = doc.body[2]!

test('typing around locked links and chips: split, merge, delete a link or chip, copy a paragraph, all pass', () => {
  const p = pane(editor, locks)
  const split = [doc.body[0], doc.body[1], {...para, children: [span('s1', 'Se', ['m'])]}, {_key: 'b2', _type: 'block', style: 'normal', markDefs: [para.markDefs![0]], children: [span('s1b', 'e ', ['m']), para.children![1], span('s2', '.')]}]
  assert.equal(p.set('body', split), false, 'Enter inside linked text, before a chip')
  assert.equal(p.set('body', [doc.body[0], doc.body[1], {...para, children: [...para.children!, span('s3', ' More')]}]), false, 'a merge')
  assert.equal(p.set('body[_key=="b"]', {...para, markDefs: [], children: [span('s1', 'See '), span('s2', '.')]}), false, 'a link and a chip deleted')
  assert.equal(p.set('body', [...doc.body, {...structuredClone(para), _key: 'b3'}]), false, 'a paragraph copied')
  assert.equal(p.set('body', [...doc.body, {...doc.body[0], _key: 'c2'}]), false, 'a callout copied, its read-only tone too')
  // Still refused: a link or chip whose locked value changes, wherever it went, or a new one carrying a value.
  assert.equal(p.set('body', [doc.body[0], doc.body[1], {...split[2], markDefs: [{_key: 'm', _type: 'link', href: 'https://evil.example'}]}, split[3]]), true)
  assert.equal(p.set('body[_key=="b"]', {...para, markDefs: [...para.markDefs!, {_key: 'm9', _type: 'link', href: 'https://new.example'}]}), true)
  p.done()
})

test('two annotations of one key: each is compared with the one where it stands', () => {
  const twin = (href2: string) => [
    {_key: 'b1', _type: 'block', markDefs: [{_key: 'm', _type: 'link', href: 'https://official.example'}], children: [span('x1', 'A', ['m'])]},
    {_key: 'b2', _type: 'block', markDefs: [{_key: 'm', _type: 'link', href: href2}], children: [span('x2', 'B', ['m'])]},
  ]
  const id = `w-${Math.random()}`
  const key = {}
  showDoc(id, key, false, paneFieldLock(() => ({schema: post, doc: {_id: 'w', body: twin('https://other.example')}, rules: locks, canvas: 'editable', schemas: [quoteRef]}), editor, () => {}))
  assert.equal(fieldLocked(id, 'body', {value: twin('https://official.example')}), true)
  assert.equal(fieldLocked(id, 'body', {value: twin('https://other.example')}), false)
  hideDoc(id, key)
})

const tableDoc = (who: string, href: string) => ({
  _id: 't',
  body: [{_key: 't', _type: 'table', rows: [{_key: 'r1', _type: 'row', cells: [{_key: 'c1', _type: 'cell', value: [{_key: 'tb', _type: 'block', style: 'normal', markDefs: [{_key: 'm2', _type: 'link', href}], children: [span('x', 'Hi ', ['m2']), {_key: 'i2', _type: 'mention', who}]}]}]}]}],
})
const tablePost = {...post, fields: [{...post.fields[1], blocks: {of: [{name: 'table'}], inline: [{name: 'mention', fields: [{name: 'who', type: 'string'}]}], annotations: [{name: 'link', fields: [{name: 'href', type: 'url'}]}]}}]} as unknown as Schema
function tablePane() {
  const id = `t-${Math.random()}`
  const key = {}
  showDoc(id, key, false, paneFieldLock(() => ({schema: tablePost, doc: tableDoc('Ann', 'https://a.example'), rules: locks, canvas: 'editable', schemas: []}), editor, () => {}))
  return {set: (path: string, value: unknown) => fieldLocked(id, path, {value}), done: () => hideDoc(id, key)}
}

test("a table's cells: their inline objects and annotations are judged as at the top", () => {
  const p = tablePane()
  const cell = 'body[_key=="t"].rows[_key=="r1"].cells[_key=="c1"].value[_key=="tb"]'
  assert.equal(p.set(`${cell}.children[_key=="i2"].who`, 'Evil'), true)
  assert.equal(p.set(`${cell}.markDefs[_key=="m2"].href`, 'https://evil.example'), true)
  assert.equal(p.set('body', tableDoc('Ann', 'https://evil.example').body), true)
  assert.equal(p.set('body', tableDoc('Ann', 'https://a.example').body), false)
  assert.equal(p.set(`${cell}.children[_key=="x"].text`, 'Hello '), false, 'typing in a cell')
  p.done()
})

test("an image's declared field, a type declared read-only, an undeclared field's rule, and a key the path grammar cannot read", () => {
  const odd = {
    ...post,
    fields: [{...post.fields[1], blocks: {of: [{name: 'image', fields: [{name: 'alt', type: 'string', readOnly: true}]}, {name: 'locked', readOnly: true, fields: [{name: 'x', type: 'string'}]}], inline: [{name: 'tag'}]}}],
  } as unknown as Schema
  const d = {_id: 'o', body: [{_key: 'img', _type: 'image', alt: 'A'}, {_key: 'L', _type: 'locked', x: 'x'}, {_key: 'b', _type: 'block', markDefs: [], children: [{_key: 'g', _type: 'tag', labels: ['a']}]}, {_key: 'k"', _type: 'locked', x: 'y'}]}
  const id = `o-${Math.random()}`
  const key = {}
  showDoc(id, key, false, paneFieldLock(() => ({schema: odd, doc: d, rules: {'post.body.tag.labels': {readOnly: true}}, canvas: 'editable', schemas: []}), editor, () => {}))
  const set = (path: string, value: unknown) => fieldLocked(id, path, {value})
  assert.equal(set('body[_key=="img"].alt', 'B'), true)
  assert.equal(set('body[_key=="L"].x', 'changed'), true)
  assert.equal(set('body[_key=="b"].children[_key=="g"].labels', ['evil']), true)
  assert.equal(set('body', d.body.map((x) => (x._key === 'k"' ? {...x, x: 'z'} : x))), true)
  assert.equal(set('body[_key=="k""].x', 'z'), true)
  hideDoc(id, key)
})
