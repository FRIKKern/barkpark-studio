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

test('a copied Query URL reads back as the query, params, dataset, version and perspective it was made from', () => {
  const params = {t: 'post', n: 3, tags: ['a', 'b'], on: true, none: null}
  const path = groqPath('e2e-local', 'v2025-02-19', '*[_type == $t && title match "a&b?"][0...$n]', params, 'published')
  const want = {query: '*[_type == $t && title match "a&b?"][0...$n]', params, dataset: 'e2e-local', version: 'v2025-02-19', perspective: 'published'}
  assert.deepEqual(parseQueryUrl(path), want)
  assert.deepEqual(parseQueryUrl(`  https://api.example.com/w/acme/p/blog${path}\n`), want) // the whole href, as Copy URL gives it
  assert.deepEqual(parseQueryUrl(groqPath('prod', 'vX', 'count(*)', {}, 'raw')), {query: 'count(*)', params: {}, dataset: 'prod', version: 'vX', perspective: 'raw'})
  assert.deepEqual(parseQueryUrl('https://abc.api.sanity.io/v2021-10-21/data/query/production?query=*'), {query: '*', params: {}, dataset: 'production', version: 'v2021-10-21'})
  // Anything else pastes as text.
  for (const text of ['*[_type == "post"]', 'https://example.com/', 'https://example.com/v1/data/doc/prod/abc', '/v2025-02-19/data/query/prod', '/v99/data/query/prod?query=*', 'post?limit=5', 'see https://x.io/v1/data/query/p?query=*'])
    assert.equal(parseQueryUrl(text), null, text)
  // A $param that is not JSON: not a Query URL Vision made.
  assert.equal(parseQueryUrl('/v1/data/query/prod?query=*[_type==$t]&$t=post'), null)
})
