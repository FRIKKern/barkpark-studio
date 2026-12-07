import assert from 'node:assert/strict'
import {test} from 'node:test'
import {configRefFilter, groqKeepPath, isGroqFilter, referencingPath, refFilterOf, refFilterParams, type RefFilterContext, type ReferenceFilter} from './ref-filter.ts'

test("a reference filter reads in Sanity's GROQ form and in Barkpark's query terms", () => {
  const groq = refFilterOf({filter: ' name != $skip ', filterParams: {skip: 'Alan Turing'}})
  assert.deepEqual(groq, {groq: 'name != $skip', params: {skip: 'Alan Turing'}})
  assert.ok(isGroqFilter(groq))
  assert.equal(refFilterParams(groq), '', 'a GROQ filter adds no query terms')
  assert.deepEqual(refFilterOf({filter: 'isSeries == true'}), {groq: 'isSeries == true', params: {}})
  const terms = refFilterOf({filter: {name: {neq: 'Alan Turing'}}})
  assert.equal(refFilterParams(terms), '&filter[name][neq]=Alan%20Turing')
  assert.equal(refFilterOf({filter: '  '}), undefined)
  assert.equal(refFilterOf(undefined), undefined)
  assert.equal(refFilterOf([{title: 'a', value: 'a'}]), undefined, "a select's list is not a filter")
})

test('the GROQ filter runs over the candidates with its params, as Barkpark’s picker asks', () => {
  const url = new URL(groqKeepPath('ci-2', {groq: 'name != $skip', params: {skip: 'Alan Turing'}}, ['author-alan', 'drafts.author-x']), 'http://x')
  assert.equal(url.pathname, '/v2025-02-19/data/query/ci-2')
  assert.equal(url.searchParams.get('query'), '*[_id in $bpCandidateIds && (name != $skip)]._id')
  assert.equal(url.searchParams.get('$skip'), '"Alan Turing"')
  assert.equal(url.searchParams.get('$bpCandidateIds'), '["author-alan","drafts.author-x"]')
  assert.equal(url.searchParams.get('perspective'), 'raw')
})

test("global search asks for every doc that references a matching target, in any field (Sanity's reference boost)", () => {
  // Sanity (e2e-local, 'Lovelace', 2026-10-26): every doc that references author-ada is a hit
  // with score 5, also through a field the type's preview does not show.
  const url = new URL(referencingPath('e2e-local', ['post', 'article'], ['author-ada']), 'http://x')
  assert.equal(url.pathname, '/v2025-02-19/data/query/e2e-local')
  assert.equal(url.searchParams.get('query'), '*[_type in $types && references($ids)]{_id, _type}')
  assert.equal(url.searchParams.get('$types'), '["post","article"]')
  assert.equal(url.searchParams.get('$ids'), '["author-ada"]')
  assert.equal(url.searchParams.get('perspective'), 'raw')
})

test("the config's reference filter follows the open document, as Sanity's filter callback", () => {
  const asked: RefFilterContext[] = []
  const byCategory: ReferenceFilter = (c) => (asked.push(c), {filter: 'category._ref == $cat', params: {cat: (c.document.category as {_ref?: string} | undefined)?._ref}})
  const filters = {'post.author': byCategory}
  const post = {_type: 'post', title: 'A', category: {_ref: 'cat-news'}}
  assert.deepEqual(configRefFilter(filters, 'post', 'author', {document: post, value: undefined}), {groq: 'category._ref == $cat', params: {cat: 'cat-news'}})
  assert.equal(asked[0]!.document, post)
  assert.equal(asked[0]!.parent, post, "a top-level field's parent is the document")
  assert.deepEqual(asked[0]!.path, ['author'])
  // Another category, another filter: the search asks again with it.
  assert.deepEqual(configRefFilter(filters, 'post', 'author', {document: {...post, category: {_ref: 'cat-sport'}}, value: undefined})?.params, {cat: 'cat-sport'})
  // None picked yet: the param goes as null, never dropped (JSON has no undefined).
  assert.deepEqual(configRefFilter(filters, 'post', 'author', {document: {_type: 'post'}, value: undefined})?.params, {cat: null})
  assert.equal(configRefFilter(filters, 'article', 'author', {document: post, value: undefined}), undefined, 'another type has none')
  assert.equal(configRefFilter(undefined, 'post', 'author', {document: post, value: undefined}), undefined)
})

test("an array item's reference is keyed without the item, and gets its own parent and value", () => {
  const asked: RefFilterContext[] = []
  const filters: Record<string, ReferenceFilter> = {'post.links.author': (c) => (asked.push(c), {filter: 'role == $role', params: {role: (c.parent as {role?: string}).role}})}
  const item = {_key: 'a', role: 'editor'}
  const post = {_type: 'post', links: [item]}
  const out = configRefFilter(filters, 'post', 'links[_key=="a"].author', {document: post, parent: item, value: {_ref: 'author-ada'}})
  assert.deepEqual(out, {groq: 'role == $role', params: {role: 'editor'}})
  assert.equal(asked[0]!.parent, item)
  assert.deepEqual(asked[0]!.value, {_ref: 'author-ada'})
  assert.deepEqual(asked[0]!.path, ['links', {_key: 'a'}, 'author'])
})

test("no answer, a throw or a Promise leaves the schema's filter", () => {
  const doc = {_type: 'post'}
  const error = console.error
  console.error = () => {}
  try {
    for (const fn of [() => undefined, () => ({filter: '  '}), () => { throw new Error('boom') }, () => Promise.resolve({filter: 'a == 1'})] as unknown[])
      assert.equal(configRefFilter({'post.author': fn as ReferenceFilter}, 'post', 'author', {document: doc, value: undefined}), undefined)
  } finally {
    console.error = error
  }
  assert.deepEqual(configRefFilter({'post.author': () => ({filter: 'a == 1'})}, 'post', 'author', {document: doc, value: undefined}), {groq: 'a == 1', params: {}})
})
