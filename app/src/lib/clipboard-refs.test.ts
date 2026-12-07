import {test} from 'node:test'
import assert from 'node:assert/strict'
import {register} from 'node:module'
// A reference is signed with every type its field's `to` accepts (lib/clipboard.ts signature), and a
// paste lands where the field accepts each of them: an author copied from to [author] pastes into
// to [person, author], as in Sanity. clipboard.ts reaches components/Toasts, so it loads through save-flow.hooks.mjs.
register('./save-flow.hooks.mjs', import.meta.url)
const {signature, transfer} = await import('./clipboard.ts')

const author = {name: 'by', type: 'reference', refType: 'author', to: [{type: 'author'}]} as never
const personOrAuthor = {name: 'credit', type: 'reference', refType: 'person', to: [{type: 'person'}, {type: 'author'}]} as never
const person = {name: 'owner', type: 'reference', refType: 'person', to: [{type: 'person'}]} as never
const ref = {_type: 'reference', _ref: 'a1'}

test('a reference is signed with every type its to accepts, sorted; refType when it has no to', () => {
  assert.equal(signature(personOrAuthor), 'reference:author,person')
  assert.equal(signature({name: 'r', type: 'reference', refType: 'author'} as never), 'reference:author')
})

test('an author reference pastes into a person-or-author field', () => {
  const r = transfer({name: 'by', sig: signature(author), value: ref}, personOrAuthor, undefined)
  assert.ok('value' in r)
  assert.equal(((r as {value: unknown}).value as {_ref: string})._ref, 'a1')
})

test('an author reference is refused by a person-only field, and the why names both', () => {
  const r = transfer({name: 'by', sig: signature(author), value: ref}, person, undefined)
  assert.ok('why' in r)
  assert.match((r as {why: string}).why, /author/)
  assert.match((r as {why: string}).why, /person/)
})

test('a person-or-author reference is refused by an author-only field: it may hold a person', () => {
  assert.ok('why' in transfer({name: 'credit', sig: signature(personOrAuthor), value: ref}, author, undefined))
})

test('a list of author references pastes into a list of person-or-author references', () => {
  const list = (of: unknown) => ({name: 'refs', type: 'arrayOf', of}) as never
  const items = [{_key: 'k1', _type: 'reference', _ref: 'a1'}]
  const r = transfer({name: 'refs', sig: signature(list(author)), value: items}, list(personOrAuthor), undefined)
  assert.ok('value' in r)
  assert.equal(((r as {value: unknown}).value as {_ref: string}[])[0]!._ref, 'a1')
})
