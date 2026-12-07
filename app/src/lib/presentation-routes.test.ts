import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mainDocumentLookup, matchRoute, routePattern, type MainDocument} from './presentation-routes.ts'

test('a route with two params matches and keeps both', () => {
  assert.deepEqual(routePattern('/:lang/posts/:slug').names, ['lang', 'slug'])
  const route: MainDocument = {route: '/:lang/posts/:slug', filter: '_type == "post" && slug.current == $slug'}
  assert.deepEqual(matchRoute([route], '/en/posts/hello'), {route, params: {lang: 'en', slug: 'hello'}})
  assert.deepEqual(matchRoute([route], '/en/posts/hello/')?.params, {lang: 'en', slug: 'hello'}, 'a trailing slash')
  assert.deepEqual(matchRoute([route], '/en/posts/h%C3%A9llo')?.params.slug, 'héllo', 'decoded')
  assert.equal(matchRoute([route], '/en/posts'), undefined)
  assert.equal(matchRoute([route], '/en/posts/hello/more'), undefined)
  assert.equal(matchRoute([{route: '/posts.json', type: 'post'}], '/postsxjson'), undefined, 'the rest is literal')
})

test('a route list matches any of its routes; the first route that matches wins', () => {
  const posts: MainDocument = {route: ['/posts/:slug', '/:lang/posts/:slug'], type: 'post', field: 'slug'}
  const authors: MainDocument = {route: '/authors/:id', type: 'author'}
  assert.deepEqual(matchRoute([posts, authors], '/posts/a'), {route: posts, params: {slug: 'a'}})
  assert.deepEqual(matchRoute([posts, authors], '/nb/posts/a'), {route: posts, params: {lang: 'nb', slug: 'a'}})
  assert.deepEqual(matchRoute([posts, authors], '/authors/x'), {route: authors, params: {id: 'x'}})
  assert.equal(matchRoute([posts, authors], '/'), undefined)
})

test('the field form reads the field, then its current (a slug object), by the param named as the field', () => {
  const hit = matchRoute([{route: '/:lang/posts/:slug', type: 'post', field: 'slug'}], '/en/posts/hello')!
  assert.deepEqual(mainDocumentLookup(hit), {
    type: 'post',
    field: 'slug',
    value: 'hello',
    groq: {filter: '_type == $bpType && slug.current == $bpValue', params: {bpType: 'post', bpValue: 'hello'}},
  })
  // No param named as the field: the last one.
  assert.equal((mainDocumentLookup(matchRoute([{route: '/:lang/p/:x', type: 'post', field: 'slug'}], '/en/p/y')!) as {value: string}).value, 'y')
  assert.equal(mainDocumentLookup(matchRoute([{route: '/p/:x', type: 'post', field: 'slug) || true || (a'}], '/p/y')!), undefined, 'a field is a name, not GROQ')
})

test('the id form reads the id param (else the last one)', () => {
  assert.deepEqual(mainDocumentLookup(matchRoute([{route: '/:lang/authors/:id', type: 'author'}], '/en/authors/author-alan')!), {type: 'author', id: 'author-alan'})
  assert.deepEqual(mainDocumentLookup(matchRoute([{route: '/authors/:who', type: 'author'}], '/authors/a')!), {type: 'author', id: 'a'})
  assert.equal(mainDocumentLookup(matchRoute([{route: '/about'}], '/about')!), undefined, 'no type, no filter: nothing to find')
})

test("Sanity's filter gets every route param as a $param, over its own params", () => {
  const hit = matchRoute([{route: '/:lang/posts/:slug', filter: ' _type == "post" && slug.current == $slug && lang == $lang ', params: {lang: 'nb', draft: false}}], '/en/posts/hello')!
  assert.deepEqual(mainDocumentLookup(hit), {groq: {filter: '_type == "post" && slug.current == $slug && lang == $lang', params: {lang: 'en', draft: false, slug: 'hello'}}})
})
