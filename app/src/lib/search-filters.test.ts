// J38: the search filter model, checked against what Sanity 6.17 shows.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Schema} from './data.ts'
import {allFields, BUILTINS, schemaFields, filterLabel, filterMenu, labelText, newFilter, operatorsFor, toRefFilter, type SearchFilter} from './search-filters.ts'

const post: Schema = {
  name: 'post',
  title: 'Post',
  fields: [
    {name: 'title', title: 'Title', type: 'string'},
    {name: 'slug', title: 'Slug', type: 'slug'},
    {name: 'rating', title: 'Rating', type: 'number'},
    {name: 'publishedAt', title: 'Published at', type: 'datetime'},
    {name: 'stage', title: 'Stage', type: 'select', options: ['idea', 'done']},
    {name: 'seo', title: 'Seo', type: 'composite', fields: [{name: 'metaTitle', title: 'Meta Title', type: 'string'}]},
    {name: 'categories', title: 'Categories', type: 'arrayOf', of: {name: 'category', type: 'reference', refType: 'category'}},
    {name: 'tags', title: 'Tags', type: 'tags'},
    {name: 'day', title: 'Day', type: 'date'},
  ],
}
const author: Schema = {name: 'author', title: 'Author', fields: [{name: 'name', title: 'Name', type: 'string'}, {name: 'slug', title: 'Slug', type: 'slug'}]}
const fields = new Map([...BUILTINS, ...allFields([post, author])].map((f) => [f.key, f]))
const f = (field: string, op: SearchFilter['op'], value?: string, to?: string): SearchFilter => ({id: 'x', field, op, value, to})

test('Add filter: dates, then All fields; with types picked, Shared fields and one list per type', () => {
  const titles = (types: string[], find = '') => filterMenu([post, author], types, find).map((s) => [s.title, s.fields.map((x) => x.title)])
  assert.deepEqual(titles([])[1], ['All fields', ['Categories', 'Day', 'Meta Title', 'Name', 'Published at', 'Rating', 'Slug', 'Stage', 'Tags', 'Title']])
  assert.deepEqual(titles(['author', 'post']).map(([t]) => t), [undefined, 'Shared fields', 'Author', 'Post'])
  assert.deepEqual(titles(['author', 'post'])[1], ['Shared fields', ['Slug']])
  assert.deepEqual(titles([], 'title'), [['All fields', ['Meta Title', 'Title']]])
})

test('filters become Barkpark query filters; a type without the field drops out', () => {
  const now = new Date('2026-10-08T12:00:00Z')
  assert.deepEqual(toRefFilter(post, [f('seo.metaTitle:string', 'contains', 'post 1'), f('rating:number', 'range', '2', '4')], fields, now), {
    'seo.metaTitle': {contains: 'post 1'},
    rating: {gte: '2', lte: '4'},
  })
  assert.deepEqual(toRefFilter(post, [{...f('_updatedAt', 'last', '7'), unit: 'days'}, f('stage:select', 'defined')], fields, now), {
    _updatedAt: {gte: '2026-10-01T12:00:00Z'},
    stage: {is: 'notnull'},
  })
  assert.equal(toRefFilter(author, [f('rating:number', 'eq', '3')], fields, now), null)
  // Not set yet: asks nothing.
  assert.deepEqual(toRefFilter(post, [f('title:string', 'contains')], fields, now), {})
})

test('chip wording is Sanity\'s', () => {
  const label = (x: SearchFilter) => labelText(filterLabel(x, fields.get(x.field)))
  assert.equal(label(f('rating:number', 'gte', '3')), 'Rating ≥ 3')
  assert.equal(label({...f('_updatedAt', 'last', '7'), unit: 'days'}), 'Edited at is in the last 7 days')
  assert.equal(label(f('stage:select', 'notDefined')), 'Stage is empty')
  assert.equal(label(f('title:string', 'contains')), 'Title')
})

test('"in the last N months" on the 31st starts on the last day of the shorter month, as date-fns subMonths', () => {
  const last = (n: string, unit: 'months' | 'years', now: Date) => toRefFilter(post, [{...f('day:date', 'last', n), unit}], fields, now)
  assert.deepEqual(last('1', 'months', new Date(2026, 2, 31, 12)), {day: {gte: '2026-02-28'}})
  assert.deepEqual(last('1', 'years', new Date(2028, 1, 29, 12)), {day: {gte: '2027-02-28'}})
  assert.deepEqual(last('2', 'months', new Date(2026, 4, 15, 12)), {day: {gte: '2026-03-15'}})
})

test('"in the last 7 days" on a date field starts on the local day 7 back, in any zone', () => {
  const tz = process.env.TZ
  try {
    for (const zone of ['Pacific/Kiritimati', 'Asia/Tokyo', 'UTC', 'America/Los_Angeles', 'Pacific/Pago_Pago']) {
      process.env.TZ = zone
      for (const [h, m] of [[0, 30], [23, 30]]) {
        const now = new Date(2026, 2, 10, h, m)
        assert.deepEqual(toRefFilter(post, [{...f('day:date', 'last', '7'), unit: 'days'}], fields, now), {day: {gte: '2026-03-03'}}, `${zone} ${h}:${m}`)
      }
    }
  } finally {
    if (tz === undefined) delete process.env.TZ
    else process.env.TZ = tz
  }
})

test('a new boolean filter is "is True" at once, a new date "in the last 7 days" (Sanity\'s)', () => {
  assert.deepEqual(newFilter({key: 'agree:boolean', path: 'agree', title: 'Agree', kind: 'boolean', types: ['post']}, 'x'), {id: 'x', field: 'agree:boolean', op: 'eq', value: 'true'})
  assert.deepEqual(newFilter(fields.get('_updatedAt')!, 'x'), {id: 'x', field: '_updatedAt', op: 'last', value: '7', unit: 'days'})
})

test('the operators barkpark#22106 added: does not contain, includes, counts, a date is not', () => {
  const now = new Date('2026-10-08T12:00:00Z')
  assert.deepEqual(operatorsFor(fields.get('title:string')!)[0], ['contains', 'notContains'])
  assert.deepEqual(operatorsFor(fields.get('categories:arrayRef')!).flat(), ['includes', 'notIncludes', 'defined', 'notDefined', 'countEq', 'countNeq', 'countGt', 'countGte', 'countLt', 'countLte', 'countRange'])
  assert.deepEqual(operatorsFor(fields.get('tags:array')!)[0], ['defined', 'notDefined'])
  assert.deepEqual(operatorsFor(fields.get('day:date')!)[2], ['eq', 'neq'])
  assert.deepEqual(fields.get('categories:arrayRef')!.refTypes, ['category'])
  assert.deepEqual(
    toRefFilter(post, [f('title:string', 'notContains', 'draft'), f('categories:arrayRef', 'notIncludes', 'category-guide'), f('tags:array', 'countRange', '1', '3'), f('day:date', 'neq', '2026-10-01')], fields, now),
    {title: {notContains: 'draft'}, categories: {nhas: 'category-guide'}, tags: {countGte: '1', countLte: '3'}, day: {neq: '2026-10-01'}},
  )
  assert.deepEqual(toRefFilter(post, [f('categories:arrayRef', 'includes', 'category-guide'), f('tags:array', 'countGt', '2')], fields, now), {categories: {has: 'category-guide'}, tags: {countGt: '2'}})
  const label = (x: SearchFilter) => labelText(filterLabel(x, fields.get(x.field)))
  assert.equal(label(f('title:string', 'notContains', 'draft')), 'Title does not contain draft')
  assert.equal(label({...f('categories:arrayRef', 'includes', 'category-guide'), label: 'Guide'}), 'Categories includes Guide')
  assert.equal(label(f('tags:array', 'countEq', '1')), 'Tags has 1 item')
  assert.equal(label(f('tags:array', 'countGte', '2')), 'Tags has ≥ 2 items')
  assert.equal(label(f('tags:array', 'countNeq', '2')), 'Tags does not have 2 items')
  assert.equal(label(f('tags:array', 'countRange', '1', '3')), 'Tags has between 1 → 3 items')
})

test('the pinned "Contains document, image or file" (barkpark _references)', () => {
  const now = new Date('2026-10-08T12:00:00Z')
  const refs = fields.get('_references')!
  assert.deepEqual(operatorsFor(refs), [['refDocument', 'refImage', 'refFile']])
  assert.deepEqual(toRefFilter(author, [{...f('_references', 'refDocument', 'post-01'), label: 'Fixture post 01'}], fields, now), {_references: {'': 'post-01'}})
  assert.equal(labelText(filterLabel({...f('_references', 'refImage', 'asset-x'), label: 'cat.png'}, refs)), 'Contains document, image or file → cat.png')
})

test('a date-time "is not" is "not on that day" (barkpark nbetween)', () => {
  const now = new Date('2026-10-08T12:00:00Z')
  assert.deepEqual(operatorsFor(fields.get('_updatedAt')!).at(-1), ['eq', 'neq'])
  const got = toRefFilter(post, [f('publishedAt:datetime', 'neq', '2026-10-01')], fields, now)!
  const [from, to] = got.publishedAt!.nbetween!.split(',')
  assert.equal(new Date(to!).getTime() - new Date(from!).getTime(), 24 * 3600_000 - 1)
  assert.equal(new Date(from!).getTime(), new Date('2026-10-01T00:00').getTime())
})

test('a select filter titles its options as the form does (capitalised values, legacy label)', () => {
  const [field] = schemaFields({name: 'doc', title: 'Doc', fields: [{name: 'state', title: 'State', type: 'select', options: ['draft', {value: 'x', label: 'Ex'}]}]} as Schema)
  assert.deepEqual(field!.options, [{value: 'draft', title: 'Draft'}, {value: 'x', title: 'Ex'}])
  assert.equal(labelText(filterLabel(f('state:select', 'eq', 'draft'), field)), 'State is Draft')
})
