import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mainDocumentLookup, matchRoute, type DocumentResolverContext, type MainDocument} from './presentation-routes.ts'

const lookup = (route: MainDocument, path: string) => mainDocumentLookup(matchRoute([route], path)!, {path, origin: 'https://site.test'})

test("Sanity's resolve(ctx) builds the filter and params from the route's params", () => {
  const route: MainDocument = {route: '/:lang/p/:slug', resolve: ({params}) => ({filter: 'slug.current == $s', params: {s: params.slug}})}
  assert.deepEqual(lookup(route, '/en/p/x'), {groq: {filter: 'slug.current == $s', params: {s: 'x'}}})
  let seen: DocumentResolverContext | undefined
  lookup({route: '/:lang/p/:slug', resolve: (ctx) => ((seen = ctx), undefined)}, '/en/p/x')
  assert.deepEqual(seen, {origin: 'https://site.test', params: {lang: 'en', slug: 'x'}, path: '/en/p/x'})
})

test('a resolve that returns undefined, throws or gives an empty filter finds nothing', () => {
  assert.equal(lookup({route: '/:lang/p/:slug', resolve: () => undefined}, '/en/p/x'), undefined)
  assert.equal(lookup({route: '/p/:slug', resolve: () => { throw new Error('no') }}, '/p/x'), undefined)
  assert.equal(lookup({route: '/p/:slug', resolve: () => ({filter: '  '})}, '/p/x'), undefined)
})

test('filter and params may be functions of the context; a route param still wins', () => {
  const route: MainDocument = {route: '/:lang/p/:slug', filter: ({params}) => `_type == "post" && language == "${params.lang}" && slug.current == $slug`, params: ({path}) => ({path, slug: 'never'})}
  assert.deepEqual(lookup(route, '/nb/p/hei'), {groq: {filter: '_type == "post" && language == "nb" && slug.current == $slug', params: {path: '/nb/p/hei', slug: 'hei', lang: 'nb'}}})
  assert.equal(lookup({route: '/p/:slug', filter: () => ''}, '/p/x'), undefined)
  assert.equal(lookup({route: '/p/:slug', filter: 'slug.current == $slug', params: () => { throw new Error('no') }}, '/p/x'), undefined)
})
