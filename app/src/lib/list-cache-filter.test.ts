// barkpark#26358: a save put the document into every cached list of its type, filtered
// ones included, so a tree child moved under another parent showed in the root pane (and
// stayed in its old level) until a reload. A list now takes it only when its filter holds.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {QueryClient} from '@tanstack/react-query'
import type {Doc, ListPage} from './data.ts'
import type {DeskFilter} from './desk.ts'

register('./save-flow.hooks.mjs', import.meta.url)
const edits = await import('./edits.ts')
const {deskFilterMatches} = await import('./desk.ts')
Object.defineProperty(globalThis.navigator, 'onLine', {value: true, configurable: true})
;(globalThis as Record<string, unknown>).saveFlowServer = {read: async () => null, fetch: async () => new Promise(() => {})}
after(() => edits.forgetEdits())

const ref = (id: string) => ({_type: 'reference', _ref: id})
const doc = (id: string, fields: Record<string, unknown>): Doc =>
  ({_id: id, _publishedId: id, _type: 'category', _rev: 'r1', _draft: false, _hasPublished: true, _updatedAt: '2026-01-01T00:00:00Z', ...fields})
const listKey = (filter?: DeskFilter) => (filter ? ['list', 'category', 'updated', 50, filter] : ['list', 'category', 'updated', 50])
const ids = (qc: QueryClient, filter?: DeskFilter) => qc.getQueryData<ListPage>(listKey(filter))?.docs.map((d) => d._publishedId)

const root: DeskFilter = {'content.parent': {is: 'null'}}
const under = (parent: string): DeskFilter => ({'content.parent._ref': {eq: parent}})

function cached() {
  const a = doc('cat-a', {title: 'A'})
  const b = doc('cat-b', {title: 'B'})
  const kid = doc('kid', {title: 'Kid', parent: ref('cat-a')})
  const qc = new QueryClient()
  qc.setQueryData(['doc', 'kid'], kid)
  qc.setQueryData<ListPage>(listKey(), {docs: [a, b, kid], hasMore: false})
  qc.setQueryData<ListPage>(listKey(root), {docs: [a, b], hasMore: false})
  qc.setQueryData<ListPage>(listKey(under('cat-a')), {docs: [kid], hasMore: false})
  qc.setQueryData<ListPage>(listKey(under('cat-b')), {docs: [], hasMore: false})
  return {qc, kid}
}

test('a tree child moved to another parent leaves its old level and never shows in the root pane', () => {
  const {qc, kid} = cached()
  edits.edit(qc, kid, 'parent', ref('cat-b'))
  assert.deepEqual(ids(qc, root), ['cat-a', 'cat-b'], 'the root level holds only parentless categories')
  assert.deepEqual(ids(qc, under('cat-a')), [], 'its old level lets it go')
  assert.deepEqual(ids(qc, under('cat-b')), ['kid'], 'its new level takes it')
  assert.deepEqual(ids(qc), ['kid', 'cat-a', 'cat-b'], 'the unfiltered list still takes it first')
  edits.forgetEdits()
})

test('a save that keeps the filter true updates the row in its list', () => {
  const {qc, kid} = cached()
  edits.edit(qc, kid, 'title', 'Kid renamed')
  assert.deepEqual(ids(qc, under('cat-a')), ['kid'])
  assert.equal(qc.getQueryData<ListPage>(listKey(under('cat-a')))?.docs[0].title, 'Kid renamed')
  assert.deepEqual(ids(qc, root), ['cat-a', 'cat-b'])
  assert.deepEqual(ids(qc, under('cat-b')), [])
  edits.forgetEdits()
})

test('a list whose filter only Barkpark can judge updates an existing row in place and takes no new one', () => {
  const {qc, kid} = cached()
  const other = doc('cat-z', {title: 'Z'})
  const today: DeskFilter = {'content.from': {gte: '$today'}}
  const todayEmpty: DeskFilter = {'content.to': {gte: '$today'}}
  qc.setQueryData<ListPage>(listKey(today), {docs: [other, kid], hasMore: false})
  qc.setQueryData<ListPage>(listKey(todayEmpty), {docs: [], hasMore: false})
  edits.edit(qc, kid, 'title', 'Kid again')
  assert.deepEqual(ids(qc, today), ['cat-z', 'kid'], 'existing row stays in place')
  assert.equal(qc.getQueryData<ListPage>(listKey(today))?.docs[1].title, 'Kid again')
  assert.deepEqual(ids(qc, todayEmpty), [], 'absent row is never inserted')
  edits.forgetEdits()
})

test('removing the last matching tag drops a doc from a cached array `in` list', () => {
  const {qc, kid} = cached()
  const tagged = doc('kid', {title: 'Kid', tags: [ref('t1'), 'x']})
  const tagList: DeskFilter = {'content.tags': {in: ' t1 , t2 '}}
  qc.setQueryData(['doc', 'kid'], tagged)
  qc.setQueryData<ListPage>(listKey(tagList), {docs: [tagged], hasMore: false})
  edits.edit(qc, tagged, 'tags', ['x'])
  assert.deepEqual(ids(qc, tagList), [], 'dropped once no tag matches `in`')
  edits.forgetEdits()
})

test('deskFilterMatches reads the query API filter shape', () => {
  const d = {parent: ref('p'), tags: [ref('t1'), 'x'], kind: 'book', thumbnail: ''}
  assert.equal(deskFilterMatches(d, undefined), true)
  assert.equal(deskFilterMatches(d, {'content.parent._ref': {eq: 'p'}}), true)
  assert.equal(deskFilterMatches(d, {'content.parent._ref': {eq: 'q'}}), false)
  assert.equal(deskFilterMatches(d, {'content.parent': {eq: 'p'}}), undefined)
  assert.equal(deskFilterMatches(d, {'content.parent': {is: 'null'}}), false)
  assert.equal(deskFilterMatches(d, {'content.missing': null}), true)
  assert.equal(deskFilterMatches(d, {'content.missing': {is: 'notnull'}}), false)
  assert.equal(deskFilterMatches(d, {tags: {has: 't1'}}), true)
  assert.equal(deskFilterMatches(d, {tags: {has: 't2'}}), false)
  assert.equal(deskFilterMatches(d, {tags: {in: ' t1 , t2 '}}), true)
  assert.equal(deskFilterMatches(d, {tags: {in: 't2, t3'}}), false)
  assert.equal(deskFilterMatches(d, {tags: {in: 'x, y'}}), true)
  assert.equal(deskFilterMatches(d, {kind: {neq: 'book'}}), false)
  assert.equal(deskFilterMatches(d, {kind: {in: 'film, book'}}), true)
  assert.equal(deskFilterMatches(d, {$or: [{'content.thumbnail': {is: 'null'}}, {'content.thumbnail': {eq: ''}}], 'content.kind': {eq: 'book'}}), true)
  assert.equal(deskFilterMatches(d, {$or: [{'content.thumbnail': {is: 'null'}}, {'content.kind': {eq: 'film'}}]}), false)
  assert.equal(deskFilterMatches(d, {kind: {referencedBy: 'x'}}), undefined)
  assert.equal(deskFilterMatches(d, {kind: {eq: '$today'}}), undefined)
  assert.equal(deskFilterMatches(d, {kind: {eq: 'film'}, other: {referencedBy: 'x'}}), false)
})
