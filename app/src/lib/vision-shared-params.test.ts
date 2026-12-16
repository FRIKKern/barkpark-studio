import {test} from 'node:test'
import assert from 'node:assert/strict'
import {findSaved, NO_PARAMS, paneParams} from './vision-queries.ts'
import {personalFromShared, sharedChange, sharedDoc, sharedFromDoc} from './vision-shared-doc.ts'

// A shared saved query keeps its Params, as a personal one does (barkpark-studio#1706):
// a shared *[slug.current == $slug] comes back with its $slug.
const doc = {_id: 'vq-1', title: 'By slug', query: '*[slug.current == $slug]', params: '{"slug": "hello"}', perspective: 'drafts', dataset: 'ci', savedAt: '2026-12-01T10:00:00Z', authorEmail: 'a@example.test'}

test('shared query params: sharing stores the params', () => {
  const made = sharedDoc({title: 'By slug', query: doc.query, params: doc.params, perspective: 'drafts', dataset: 'ci'}, 'vq-1', 'a@example.test', doc.savedAt)
  assert.equal(made.params, '{"slug": "hello"}')
})

test('shared query params: a listed one brings its params back', () => {
  const q = sharedFromDoc(doc, 'a@example.test')
  assert.deepEqual([q.key, q.params, q.mine], ['vq-1', '{"slug": "hello"}', true])
})

test('shared query params: one shared before params were kept reads as {}', () => {
  const {params: _, ...old} = doc
  assert.equal(sharedFromDoc(old, null).params, '{}')
  // Whatever another client left there that is not text is no params too.
  assert.equal(sharedFromDoc({...old, params: null} as never, null).params, '{}')
  assert.equal(sharedFromDoc({...old, params: 123} as never, null).params, '{}')
})

test('shared query params: the same query with other params is not the shared one', () => {
  const q = sharedFromDoc(doc, null)
  const at = {query: doc.query, perspective: 'drafts', dataset: 'ci'}
  assert.equal(findSaved([q], {...at, params: '{"slug": "other"}'}), undefined)
  assert.equal(findSaved([q], {...at, params: '{\n  "slug":"hello"\n}'})?.key, 'vq-1')
})

test('shared query params: Update saves the new params, never the author', () => {
  const set = sharedChange({query: doc.query, params: '{"slug": "world"}', perspective: 'drafts', dataset: 'ci', savedAt: '2026-12-05T09:00:00Z', authorEmail: 'x@example.test'} as never)
  assert.equal(set.params, '{"slug": "world"}')
  assert.equal('authorEmail' in set, false)
  // A rename that trims to nothing keeps the old title.
  assert.deepEqual(sharedChange({title: '  '}), {})
})

test('shared query params: picking one fills the Params pane, {} as the empty pane', () => {
  assert.equal(paneParams(sharedFromDoc(doc, null).params), '{"slug": "hello"}')
  const {params: _, ...old} = doc
  assert.equal(paneParams(sharedFromDoc(old, null).params), NO_PARAMS)
  assert.equal(paneParams(' {} '), NO_PARAMS)
})

test('shared query params: unshare and copy to personal keep the params', () => {
  const mine = personalFromShared(sharedFromDoc(doc, 'a@example.test'), 'p-1', '2026-12-06T08:00:00Z')
  assert.deepEqual(mine, {key: 'p-1', title: 'By slug', query: doc.query, params: '{"slug": "hello"}', perspective: 'drafts', dataset: 'ci', savedAt: '2026-12-06T08:00:00Z'})
  // No author or "mine" carried into the personal list.
  assert.equal('author' in mine || 'mine' in mine, false)
})
