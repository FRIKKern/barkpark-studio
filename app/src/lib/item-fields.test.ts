import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {Field} from './data.ts'
import {fieldsOf, foldsOnTheWay, groupFieldsets, itemFieldGroups, memberTypes, objectLayout, type FieldGroup} from './item-fields.ts'

// A made-up link list: each item a link, its address fields in a collapsible "Target" fieldset
// of two columns, and a kind select that picks which fields an item shows (fieldsByType).
const link: Field = {
  name: 'link',
  type: 'composite',
  options: {typeField: 'kind', fieldsByType: {internal: ['title', 'page'], external: ['title', 'url', 'newTab']}} as Field['options'],
  fieldsets: [
    {name: 'target', title: 'Target', options: {collapsible: true, collapsed: true, columns: 2}},
    {name: 'unused', title: 'Unused'},
  ],
  fields: [
    {name: 'kind', type: 'string', options: [{value: 'internal', title: 'Internal'}, {value: 'external', title: 'External'}] as Field['options']},
    {name: 'title', type: 'string'},
    {name: 'page', type: 'reference', fieldset: 'target'},
    {name: 'url', type: 'url', fieldset: 'target'},
    {name: 'newTab', type: 'boolean', fieldset: 'target'},
  ],
}

// What the dialog draws: a field by name, a fieldset as its title and its fields.
const shape = (groups: FieldGroup[]) => groups.map((g) => ('set' in g ? {[g.set.title ?? g.set.name]: g.fields.map((f) => f.name)} : g.name))

test("an array item's fields show in its member's fieldsets, not loose", () => {
  const groups = itemFieldGroups({...link, options: undefined}, {_key: 'a'})
  assert.deepEqual(shape(groups), ['kind', 'title', {Target: ['page', 'url', 'newTab']}])
  // The fieldset as declared: Fieldset folds it (collapsed) and lays it out in two columns.
  const target = groups.find((g) => 'set' in g) as {set: NonNullable<Field['fieldsets']>[number]}
  assert.deepEqual(target.set.options, {collapsible: true, collapsed: true, columns: 2})
})

test("fieldsByType still picks an item's fields inside a fieldset", () => {
  assert.deepEqual(shape(itemFieldGroups(link, {_key: 'a', kind: 'internal'})), ['title', {Target: ['page']}])
  assert.deepEqual(shape(itemFieldGroups(link, {_key: 'b', kind: 'external'})), ['title', {Target: ['url', 'newTab']}])
  // A fieldset none of the shown fields name is not drawn (Unused above, Target here).
  const titleOnly = {...link, options: {typeField: 'kind', fieldsByType: {internal: ['title']}} as Field['options']}
  assert.deepEqual(shape(itemFieldGroups(titleOnly, {_key: 'c', kind: 'internal'})), ['title'])
  // No kind picked yet: every field, the select too.
  assert.deepEqual(fieldsOf(link, {_key: 'd'}).map((f) => f.name), ['kind', 'title', 'page', 'url', 'newTab'])
  assert.equal(memberTypes(link)?.field, 'kind')
})

test('a fieldset shows where the first of its fields comes; a field naming no declared fieldset stays loose', () => {
  const fields: Field[] = [
    {name: 'a', type: 'string', fieldset: 'later'},
    {name: 'b', type: 'string'},
    {name: 'c', type: 'string', fieldset: 'later'},
    {name: 'd', type: 'string', fieldset: 'missing'},
  ]
  assert.deepEqual(shape(groupFieldsets(fields, [{name: 'later'}])), [{later: ['a', 'c']}, 'b', 'd'])
  assert.deepEqual(shape(groupFieldsets(fields)), ['a', 'b', 'c', 'd'])
})

test("a jump to a field in an item's folded fieldset opens that fold, keyed as the dialog draws it", () => {
  const doc: Field[] = [
    {name: 'seo', type: 'composite', fieldset: 'meta', fields: [{name: 'slug', type: 'string', fieldset: 'advanced'}]},
    {name: 'links', type: 'arrayOf', of: link as Field['of']},
  ]
  assert.deepEqual(foldsOnTheWay(doc, 'links[_key=="a"].url'), ['links', 'links[_key=="a"].target'])
  // As before: the document's fieldset, the object, and the object's fieldset.
  assert.deepEqual(foldsOnTheWay(doc, 'seo.slug'), ['fieldset:meta', 'seo', 'seo.advanced'])
  // An array of several members: through their fields.
  const multi: Field[] = [{name: 'links', type: 'arrayOf', of: [{name: 'plain', type: 'composite', fields: []}, link] as unknown as Field['of']}]
  assert.deepEqual(foldsOnTheWay(multi, 'links[_key=="b"].newTab'), ['links', 'links[_key=="b"].target'])
  assert.deepEqual(foldsOnTheWay(undefined, 'links[_key=="a"].url'), ['links'])
})

test('an object folds and lays out its fields in columns, as a fieldset does', () => {
  assert.deepEqual(objectLayout({columns: 2, collapsed: true}), {collapsible: true, collapsed: true, columns: 2})
  assert.deepEqual(objectLayout({collapsible: true}), {collapsible: true, collapsed: false, columns: undefined})
  for (const columns of [1, '2', [2], 2.5]) assert.equal(objectLayout({columns}).columns, undefined, `columns ${JSON.stringify(columns)}`)
  assert.deepEqual(objectLayout(undefined), {collapsible: false, collapsed: false, columns: undefined})
  assert.deepEqual(objectLayout([]), {collapsible: false, collapsed: false, columns: undefined})
})
