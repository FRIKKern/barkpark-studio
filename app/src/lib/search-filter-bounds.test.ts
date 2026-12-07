// Two limits on one search filter field both apply: Sanity ANDs every filter, so the stricter one wins.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Schema} from './data.ts'
import {allFields, BUILTINS, toRefFilter, type SearchFilter} from './search-filters.ts'

const post: Schema = {
  name: 'post',
  title: 'Post',
  fields: [
    {name: 'rating', title: 'Rating', type: 'number'},
    {name: 'day', title: 'Day', type: 'date'},
    {name: 'tags', title: 'Tags', type: 'tags'},
  ],
}
const fields = new Map([...BUILTINS, ...allFields([post])].map((f) => [f.key, f]))
const f = (field: string, op: SearchFilter['op'], value?: string, to?: string): SearchFilter => ({id: 'x', field, op, value, to})
const now = new Date(2026, 9, 8, 12)
const query = (...filters: SearchFilter[]) => toRefFilter(post, filters, fields, now)

test('Rating ≥ 2 and Rating ≥ 4 keep ≥ 4, in either order', () => {
  assert.deepEqual(query(f('rating:number', 'gte', '2'), f('rating:number', 'gte', '4')), {rating: {gte: '4'}})
  assert.deepEqual(query(f('rating:number', 'gte', '4'), f('rating:number', 'gte', '2')), {rating: {gte: '4'}})
})

test('numbers compare as numbers: < 10 and < 9 keep < 9', () => {
  assert.deepEqual(query(f('rating:number', 'lt', '9'), f('rating:number', 'lt', '10')), {rating: {lt: '9'}})
  assert.deepEqual(query(f('rating:number', 'lt', '10'), f('rating:number', 'lt', '9')), {rating: {lt: '9'}})
})

test("'last 7 days' with a 2000 → 2100 range keeps the later start and the range's end", () => {
  const last = {...f('day:date', 'last', '7'), unit: 'days' as const}
  const range = f('day:date', 'range', '2000-01-01', '2100-01-01')
  const want = {day: {gte: '2026-10-01', lte: '2100-01-01'}}
  assert.deepEqual(query(last, range), want)
  assert.deepEqual(query(range, last), want)
})

test('item counts keep the larger floor and the smaller ceiling', () => {
  assert.deepEqual(query(f('tags:array', 'countRange', '1', '9'), f('tags:array', 'countGte', '3'), f('tags:array', 'countLte', '12')), {tags: {countGte: '3', countLte: '9'}})
})

test('other operators still take the last value', () => {
  assert.deepEqual(query(f('rating:number', 'eq', '2'), f('rating:number', 'eq', '4')), {rating: {eq: '4'}})
})
