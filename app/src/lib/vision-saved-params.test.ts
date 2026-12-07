import {test} from 'node:test'
import assert from 'node:assert/strict'
import {findSaved, readQueries, updateQuery, type SavedQuery} from './vision-queries.ts'

// A saved query keeps its Params, as Sanity's keep the whole Vision state: a saved
// *[slug.current == $slug] comes back with its $slug.
const saved: SavedQuery = {key: 'a', title: 'By slug', query: '*[slug.current == $slug]', params: '{"slug": "hello"}', perspective: 'drafts', dataset: 'ci', savedAt: '2026-12-01T10:00:00Z'}

test('saved query params: an entry saved before params were kept reads as {}', () => {
  const [old] = readQueries({queries: [{key: 'a', title: 'Old', query: 'post', perspective: 'drafts', dataset: 'ci', savedAt: '2026-10-10T20:00:00Z'}]})
  assert.equal(old!.params, '{}')
  assert.equal(readQueries({queries: [saved]})[0]!.params, '{"slug": "hello"}')
})

test('saved query params: the same query with other params is not already saved', () => {
  const at = {query: saved.query, perspective: 'drafts', dataset: 'ci'}
  assert.equal(findSaved([saved], {...at, params: '{"slug": "other"}'}), undefined)
  // The same params, spaced otherwise, are the same query.
  assert.equal(findSaved([saved], {...at, params: '{\n  "slug":"hello"\n}'})?.key, 'a')
  // An empty Params pane is no params, as an older entry's '{}'.
  const [old] = readQueries({queries: [{key: 'b', query: 'post', perspective: 'drafts', dataset: 'ci'}]})
  assert.equal(findSaved([old!], {query: 'post', params: '{\n  \n}', perspective: 'drafts', dataset: 'ci'})?.key, 'b')
})

test('saved query params: update keeps the new params', () => {
  const [updated] = updateQuery([saved], 'a', {query: saved.query, params: '{"slug": "world"}', perspective: 'drafts', dataset: 'ci'}, '2026-12-05T09:00:00Z')
  assert.deepEqual([updated!.params, updated!.title, updated!.savedAt], ['{"slug": "world"}', 'By slug', '2026-12-05T09:00:00Z'])
})
