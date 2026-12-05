// The Published perspective's list search asks Barkpark for published documents; it read drafts always.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {listSearchPath} from './list-search.ts'

test('a list search in the Published perspective reads published documents', () => {
  assert.equal(listSearchPath('ds', 'post', 'fox ø', 100, 'published'), '/v1/data/search/ds?q=fox%20%C3%B8&type=post&limit=100&perspective=published')
})

test('a list search in the drafts perspective reads drafts, with its offset past the first page', () => {
  assert.equal(listSearchPath('ds', 'post', 'fox ø', 100, 'drafts'), '/v1/data/search/ds?q=fox%20%C3%B8&type=post&limit=100&perspective=drafts')
  assert.equal(listSearchPath('ds', 'post', 'fox', 100, 'drafts', 200), '/v1/data/search/ds?q=fox&type=post&limit=100&offset=200&perspective=drafts')
})
