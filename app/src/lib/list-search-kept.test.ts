// A filtered desk list (Featured posts, a child list) searched only the rows it had loaded.
// Now listSearch takes a `keep` step: the server passes it the rarest word's matches and it
// returns the ones the list's filter holds. Without `keep` nothing changes.
// A kept match older than the rarest word's first page is found: the next pages go to `keep` too.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {listSearch, type Search} from './list-search.ts'

const hits: Record<string, string[]> = {
  quick: ['q1', 'q2', 'q3', 'q4'],
  fox: ['f1', 'q2', 'f3'],
}

const search: Search<string> = async (q, limit) => {
  const all = hits[q] ?? []
  return {documents: all.slice(0, limit), count: all.length}
}

test('keep gets the rarest word’s matches once, and what it returns is the answer', async () => {
  const seen: string[][] = []
  const keep = async (docs: string[]) => {
    seen.push(docs)
    return docs.filter((d) => d !== 'f1')
  }
  assert.deepEqual(await listSearch('fox', 100, search, keep), ['q2', 'f3'])
  assert.deepEqual(seen, [['f1', 'q2', 'f3']])
  seen.length = 0
  assert.deepEqual(await listSearch('quick fox', 100, search, keep), ['q2', 'f3'])
  assert.deepEqual(seen, [['f1', 'q2', 'f3']])
})

test('keep may drop every match', async () => {
  assert.deepEqual(await listSearch('fox', 100, search, async () => []), [])
})

test('without keep, the rarest word’s matches as before', async () => {
  assert.deepEqual(await listSearch('fox', 100, search), ['f1', 'q2', 'f3'])
  assert.deepEqual(await listSearch('quick fox', 2, search), ['f1', 'q2'])
})

test('a kept match past the rarest word’s first page is found', async () => {
  // 150 matches, newest first; the list's filter holds only the 120th.
  const all = Array.from({length: 150}, (_, i) => `w${i + 1}`)
  const calls: {limit: number; offset: number}[] = []
  const paged: Search<string> = async (_q, limit, offset = 0) => {
    calls.push({limit, offset})
    return {documents: all.slice(offset, offset + limit), count: all.length}
  }
  const keep = async (docs: string[]) => docs.filter((d) => d === 'w120')
  assert.deepEqual(await listSearch('word', 100, paged, keep), ['w120'])
  assert.deepEqual(calls, [
    {limit: 100, offset: 0},
    {limit: 100, offset: 100},
  ])
})

test('paging stops once the list’s page is full', async () => {
  const all = Array.from({length: 500}, (_, i) => `w${i + 1}`)
  const calls: number[] = []
  const paged: Search<string> = async (_q, limit, offset = 0) => {
    calls.push(offset)
    return {documents: all.slice(offset, offset + limit), count: all.length}
  }
  const kept = await listSearch('word', 100, paged, async (docs) => docs.filter((_, i) => i % 2 === 0))
  assert.equal(kept.length, 100)
  assert.deepEqual(calls, [0, 100])
})
