import {test} from 'node:test'
import assert from 'node:assert/strict'
import {apiVersions, customApiVersion, groqPath, groqTypes, isQueryString, parseQueryUrl} from './vision-groq.ts'

test("GROQ as Sanity's Vision sends it; Barkpark's query string still told apart", () => {
  assert.equal(isQueryString('post?filter[title][contains]=x&limit=5'), true)
  assert.equal(isQueryString('post'), true)
  assert.equal(isQueryString('*[_type == "post"][0...3]{title}'), false)
  assert.equal(isQueryString('count(*[_type == "post"])'), false)
  assert.equal(apiVersions(Date.UTC(2026, 9, 17, 23, 30)).at(-1), 'v2026-10-17') // today, in UTC
  const path = groqPath('e2e-local', 'v2025-02-19', ' *[_type == $t][0...3] ', {t: 'post', n: 3}, 'drafts')
  assert.equal(path.split('?')[0], '/v2025-02-19/data/query/e2e-local')
  const qs = new URLSearchParams(path.split('?')[1])
  assert.deepEqual([qs.get('query'), qs.get('$t'), qs.get('$n'), qs.get('perspective')], ['*[_type == $t][0...3]', '"post"', '3', 'drafts'])
  assert.ok(groqPath('e2e-local', 'v99', 'count(*)', {}, 'raw').startsWith(`/${apiVersions(Date.now()).at(-1)}/`))
  assert.deepEqual(groqTypes('*[_type == "post" || _type in ["author", \'category\']]'), ['post', 'author', 'category'])
  assert.deepEqual(groqTypes('*[defined(title)]'), [])
  assert.deepEqual(['v', 'v2024-01-01', '2024-01-01', 'vx', '1', 'v2024-13-01', 'v2024-1-1'].map(customApiVersion), [null, 'v2024-01-01', 'v2024-01-01', 'vX', 'v1', null, null])
  assert.deepEqual([' v2024-01-01', 'V1'].map(customApiVersion), ['v2024-01-01', 'v1'])
})

test('a copied Query URL reads back as query, params, dataset, API version and perspective', () => {
  const params = {t: 'post', n: 3, tags: ['a b', 'c&d'], o: {x: null}}
  const path = groqPath('e2e-local', 'v2025-02-19', ' *[_type == $t && title match "a+b"][0...$n] ', params, 'drafts')
  const want = {query: '*[_type == $t && title match "a+b"][0...$n]', params, dataset: 'e2e-local', version: 'v2025-02-19', perspective: 'drafts'}
  assert.deepEqual(parseQueryUrl(path), want)
  assert.deepEqual(parseQueryUrl(`  https://api.example.com/w/acme/p/site${path}\n`), want) // whole, as Copy gives it
  assert.deepEqual(parseQueryUrl(groqPath('production', 'vX', 'count(*)', {}, 'raw')), {query: 'count(*)', params: {}, dataset: 'production', version: 'vX', perspective: 'raw'})
  assert.deepEqual(parseQueryUrl('/v1/data/query/e2e-local?query=*'), {query: '*', params: {}, dataset: 'e2e-local', version: 'v1', perspective: undefined})
  // Anything else pastes as text.
  for (const text of ['*[_type == "post"]', 'https://example.com/', '/v1/data/query/e2e-local/post?limit=5', '/v1/data/query/e2e-local', '/v99/data/query/e2e-local?query=*', 'see /v1/data/query/e2e-local?query=*', ''])
    assert.equal(parseQueryUrl(text), null, text)
  assert.equal(parseQueryUrl('/v1/data/query/e2e-local?query=*&$t=post'), null) // a $param that isn't JSON
})
