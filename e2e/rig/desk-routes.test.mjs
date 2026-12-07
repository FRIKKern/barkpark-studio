// rig/desk-routes.mjs: on a desk page '**/_serverFn/**' means the desk's reference search, and
// only that; every other pattern, and the studio's pages, are left alone.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {SERVER_FN, deskRoutes, deskSearch} from './desk-routes.mjs'

const fakePage = () => {
  const calls = []
  return {calls, route: async (url, handler, options) => calls.push(['route', url, handler, options]), unroute: async (url, handler) => calls.push(['unroute', url, handler])}
}

test('the desk search is the GET of …/v1/data/search/<dataset>, at any scope prefix', () => {
  for (const path of ['/v1/data/search/e2e-local-desk', '/w/default/p/default/v1/data/search/e2e-local-desk'])
    assert.equal(deskSearch(new URL(`http://localhost:3237${path}?q=ada&perspective=raw`)), true, path)
  for (const path of ['/v1/data/search/e2e-local-desk/suggestions', '/v1/data/doc/e2e-local-desk/author/author-ada', '/_serverFn/abc', '/structure/post;post-07'])
    assert.equal(deskSearch(new URL(`http://localhost:3237${path}`)), false, path)
})

test('a desk page routes and unroutes the serverFn pattern as the desk search, with the handler and options as given', async () => {
  const page = fakePage()
  deskRoutes(page)
  const hold = () => {}
  await page.route(SERVER_FN, hold, {times: 1})
  await page.unroute(SERVER_FN, hold)
  assert.deepEqual(page.calls, [['route', deskSearch, hold, {times: 1}], ['unroute', deskSearch, hold]])
})

test('any other pattern passes as it is', async () => {
  const page = fakePage()
  deskRoutes(page)
  const other = (u) => u.pathname === '/x'
  await page.route('**/v1/media/**', null)
  await page.route(other, null)
  await page.unroute('**/v1/media/**')
  assert.deepEqual(page.calls.map((c) => c[1]), ['**/v1/media/**', other, '**/v1/media/**'])
})

test('control: a page not given to deskRoutes (the studio) keeps the pattern', async () => {
  const page = fakePage()
  await page.route(SERVER_FN, null)
  assert.equal(page.calls[0][1], SERVER_FN)
})
