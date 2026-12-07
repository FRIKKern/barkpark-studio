import assert from 'node:assert/strict'
import {test} from 'node:test'
import {addRecent, fromPref, recentList} from './recent-searches.ts'

// A stored list from an older studio or another tab: a null must not crash the search dialog
// (it reads r.types.length), and the same search with its types in another order is one search.
const stored = [null, {query: 'a'}, 'b', {query: 'c', types: ['post', 'author'], filters: []}, {query: 'c', types: ['author', 'post'], filters: []}]

test('a bad stored list reads as well-formed entries, each search once', () => {
  assert.deepEqual(recentList(stored), [
    {query: 'a', types: [], filters: []},
    {query: 'b', types: [], filters: []},
    {query: 'c', types: ['post', 'author'], filters: []},
  ])
  assert.deepEqual(fromPref({searches: stored}), recentList(stored))
  assert.deepEqual(recentList([null]), [])
  assert.deepEqual(recentList({}), [])
})

test('both sources keep at most five', () => {
  const many = ['1', '2', '3', '4', '5', '6', '7']
  assert.equal(recentList(many).length, 5)
  assert.equal(fromPref({searches: many})?.length, 5)
})

test('adding a search with the same types in another order moves it to the top', () => {
  const list = recentList(stored)
  const again = {query: 'c', types: ['author', 'post'], filters: []}
  assert.deepEqual(addRecent(list, again), [again, list[0], list[1]])
})
