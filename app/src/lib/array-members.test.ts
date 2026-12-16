import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import type {Field, Schema} from './data.ts'
import {choiceOptions, guessedPreview, isObjectMembers, isReferenceMembers, memberChoices, memberFor, memberName, memberPreview, membersOf, mergedReference, newMemberItem, primitiveEditor, referenceHeads, toggleChoice} from './array-members.ts'

// A made-up page builder: an array whose `of` lists two named object types, as Barkpark
// serves it (each member expanded, with `namedType`).
const banner: Field = {name: 'banner', namedType: 'banner', title: 'Banner', type: 'composite', fields: [{name: 'headline', type: 'string'}]}
const gallery: Field = {name: 'gallery', namedType: 'gallery', type: 'composite', fields: [{name: 'caption', type: 'text'}], initialValue: {columns: 3}}
const blocks = {name: 'blocks', type: 'arrayOf', of: [banner, gallery] as unknown as Field}
const schemas = [
  {name: 'banner', title: 'Banner', listPreview: {}},
  {name: 'gallery', title: 'Photo gallery', listPreview: {title: 'caption', subtitle: 'columns'}},
] as Pick<Schema, 'name' | 'title' | 'listPreview'>[]

test('page builder: an array whose of lists two member types has both, as rows of objects', () => {
  assert.deepEqual(membersOf(blocks).map(memberName), ['banner', 'gallery'])
  assert.equal(isObjectMembers(membersOf(blocks)), true)
  // One member, as a list or not, is the old single-member array.
  assert.deepEqual(membersOf({of: [banner] as unknown as Field}), [banner])
  assert.deepEqual(membersOf({of: banner}), [banner])
  assert.equal(isObjectMembers([banner]), false)
  assert.deepEqual(membersOf({}), [])
  // Two kinds of references are another input's (task-3324220d080ea394).
  assert.equal(isObjectMembers([{name: 'a', type: 'reference'}, {name: 'b', type: 'reference'}]), false)
  assert.equal(isObjectMembers([{name: 'image', type: 'image'}, {name: 'productImage', type: 'composite'}]), true)
})

test('page builder: each item takes its member by _type', () => {
  const members = membersOf(blocks)
  assert.equal(memberFor(members, {_type: 'gallery', _key: 'k1'}), gallery)
  assert.equal(memberFor(members, {_type: 'banner', _key: 'k2'}), banner)
  assert.equal(memberFor(members, {_type: 'unknown', _key: 'k3'}), undefined)
  assert.equal(memberFor(members, {_key: 'k4'}), undefined)
  assert.equal(memberFor([banner], {_key: 'k5'}), banner)
})

test('page builder: Add item offers the members and writes _type and _key', () => {
  assert.deepEqual(memberChoices(membersOf(blocks), schemas), [
    {value: 'banner', title: 'Banner'},
    {value: 'gallery', title: 'Photo gallery'},
  ])
  assert.deepEqual(newMemberItem(gallery, 'abc123'), {columns: 3, _type: 'gallery', _key: 'abc123'})
  assert.deepEqual(newMemberItem(banner, 'def456'), {_type: 'banner', _key: 'def456'})
  assert.deepEqual(newMemberItem({name: 'image', type: 'image'}, 'img1'), {_type: 'image', _key: 'img1'})
})

test('page builder: an item reads its member preview, else its named type list preview', () => {
  assert.equal(memberPreview(banner, schemas), undefined)
  assert.deepEqual(memberPreview(gallery, schemas), {title: 'caption', subtitle: 'columns'})
  assert.deepEqual(memberPreview({...banner, preview: {title: 'headline'}}, schemas), {title: 'headline'})
})

test('an item with no preview: titled by its title-like string field, its first image as media, as Sanity guesses', () => {
  const card: Field = {name: 'card', type: 'composite', fields: [{name: 'kicker', type: 'string'}, {name: 'heading', type: 'string'}, {name: 'photo', type: 'image'}]}
  assert.deepEqual(guessedPreview(card), {title: 'heading', media: 'photo'})
  assert.deepEqual(guessedPreview({fields: [{name: 'a', type: 'string'}, {name: 'b', type: 'string'}]}), {title: 'a'})
  assert.deepEqual(guessedPreview({fields: [{name: 'body', type: 'text'}]}), {})
  // A member with its own preview keeps it; the guess stands in only when there is none.
  assert.deepEqual(memberPreview({...card, preview: {title: 'kicker'}}, schemas) ?? guessedPreview(card), {title: 'kicker'})
  assert.equal(memberPreview(card, schemas), undefined)
})

test('an array of references to several types: one reference member to all of them', () => {
  const toAuthor: Field = {name: 'authorRef', type: 'reference', to: [{type: 'author'}], refType: 'author'}
  const toPost: Field = {type: 'reference', name: 'postRef', to: [{type: 'post'}, {type: 'note'}]}
  const members = membersOf({of: [toAuthor, toPost] as unknown as Field})
  assert.equal(isReferenceMembers(members), true)
  assert.equal(isObjectMembers(members), false)
  assert.equal(isReferenceMembers([toAuthor]), false)
  assert.equal(isReferenceMembers([toAuthor, banner]), false)
  const one = mergedReference(members)
  assert.equal(one.type, 'reference')
  assert.deepEqual(one.to, [{type: 'author'}, {type: 'post'}, {type: 'note'}])
  assert.equal(one.refType, 'author')
})

test('an item preview reads through a reference field only, not through an object or a list', () => {
  const section: Field = {
    name: 'hero',
    type: 'composite',
    fields: [
      {name: 'heading', type: 'string'},
      {name: 'styling', type: 'composite', fields: [{name: 'theme', type: 'select'}]},
      {name: 'cta', type: 'composite', fields: [{name: 'text', type: 'string'}]},
      {name: 'tiles', type: 'arrayOf'},
      {name: 'linkedDocument', type: 'reference', to: [{type: 'post'}]},
    ],
  }
  assert.deepEqual(referenceHeads(section, ['styling.theme', 'cta.text', 'tiles.0.image', 'heading']), [])
  assert.deepEqual(referenceHeads(section, ['linkedDocument.title', 'styling.theme', 'linkedDocument']), ['linkedDocument'])
})

test('array of primitives: each plain member type gets an editor, as strings do', () => {
  assert.equal(primitiveEditor({type: 'string'}, undefined), 'text')
  assert.equal(primitiveEditor({type: 'text'}, {}), 'text')
  assert.equal(primitiveEditor({type: 'string'}, {layout: 'tags'}), 'tags')
  assert.equal(primitiveEditor({type: 'string'}, {list: ['a', 'b']}), 'checkboxes')
  // A number list was a read-only row of chips: no Add item, no input.
  assert.equal(primitiveEditor({type: 'number'}, undefined), 'number')
  assert.equal(primitiveEditor({type: 'float'}, {}), 'number')
  assert.equal(primitiveEditor({type: 'integer'}, {}), 'integer')
  assert.equal(primitiveEditor({type: 'url'}, {}), 'url')
  assert.equal(primitiveEditor({type: 'email'}, {}), 'email')
  // A number list with options.list is checkboxes, as a string list is.
  assert.equal(primitiveEditor({type: 'number'}, {list: [1, 2, 3]}), 'checkboxes')
  assert.equal(primitiveEditor({type: 'integer'}, {list: [{value: 1, title: 'One'}]}), 'checkboxes')
  // Not plain: drawn by another input (or none yet).
  assert.equal(primitiveEditor({type: 'composite'}, {}), undefined)
  assert.equal(primitiveEditor({type: 'reference'}, {}), undefined)
  assert.equal(primitiveEditor(undefined, {}), undefined)
})

test('array of primitives: number checkboxes keep their values numbers, in the list order', () => {
  const choices = [{value: 1, title: 'One'}, 2, {value: 3}]
  assert.deepEqual(choiceOptions(choices), [{value: 1, title: 'One'}, {value: 2, title: '2'}, {value: 3, title: '3'}])
  assert.deepEqual(toggleChoice(choices, [], 3, true), [3])
  assert.deepEqual(toggleChoice(choices, [3], 1, true), [1, 3])
  assert.deepEqual(toggleChoice(choices, [1, 3], 3, false), [1])
  // A number stored as text ("2", another client's) still counts as checked, and goes out as 2.
  assert.deepEqual(toggleChoice(choices, ['2'], 1, true), [1, 2])
  // Strings stay strings.
  assert.deepEqual(toggleChoice(['a', {value: 'b', title: 'B'}], ['b'], 'a', true), ['a', 'b'])
})

// task-4a676e4c83835f8f: an Add item resolves "$today" in the member's initialValue as a new
// document does (lib/today-start.ts), in the workspace zone. Barkpark's answers for member rows
// are in fixtures/today-cases.json ("array member: …").
type Case = {name: string; now: string; zone: string | null; value: Record<string, unknown>; server: Record<string, unknown>}
const {cases} = JSON.parse(readFileSync(new URL('../../../fixtures/today-cases.json', import.meta.url), 'utf8')) as {cases: Case[]}

test('a new array member starts with today from of[].initialValue $today', () => {
  const rad: Field = {name: 'rad', type: 'composite', fields: [{name: 'dato', type: 'date'}], initialValue: {dato: '$today'}}
  // 23:30 UTC on 20 November: Oslo (UTC+1) is already on the 21st, UTC is not.
  const at = new Date('2026-11-20T23:30:00Z')
  assert.deepEqual(newMemberItem(rad, 'k1', 'Europe/Oslo', at), {dato: '2026-11-21', _type: 'rad', _key: 'k1'})
  // A workspace with no zone reads UTC, as Barkpark does.
  assert.deepEqual(newMemberItem(rad, 'k2', undefined, at), {dato: '2026-11-20', _type: 'rad', _key: 'k2'})
  const rows = cases.filter((c) => c.name.startsWith('array member:'))
  assert.ok(rows.length >= 1, 'no array member rows in fixtures/today-cases.json')
  for (const c of rows) {
    const {_type, _key, ...values} = newMemberItem({name: 'rad', type: 'composite', initialValue: c.value}, 'k', c.zone ?? undefined, new Date(c.now))
    assert.deepEqual(values, c.server, c.name)
  }
})
