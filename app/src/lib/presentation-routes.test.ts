import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mainDocumentOf, mainDocumentRead, matchRoute, type MainDocument} from './presentation-routes.ts'

test('a route with several params reads every one', () => {
  const routes: MainDocument[] = [{route: '/:lang/posts/:slug', filter: '_type == "post" && slug.current == $slug'}]
  const hit = matchRoute(routes, '/en/posts/hello')
  assert.deepEqual(hit?.params, {lang: 'en', slug: 'hello'})
  assert.deepEqual(matchRoute(routes, '/en/posts/hello/')?.params, {lang: 'en', slug: 'hello'}, 'a trailing slash is the same page')
  assert.deepEqual(matchRoute(routes, '/posts/hello%20world'), undefined, 'one param short is another page')
  assert.equal(matchRoute(routes, '/en/posts/hello/comments'), undefined)
  assert.deepEqual(matchRoute([{route: '/posts/:slug', type: 'post', field: 'slug'}], '/posts/hello%20world')?.params, {slug: 'hello world'})
  assert.deepEqual(matchRoute([{route: '/posts/:slug', type: 'post', field: 'slug'}], '/posts/100%')?.params, {slug: '100%'}, 'a bad escape is read as it is')
})

test('a route may be a list of patterns, and the first route that matches wins', () => {
  const routes: MainDocument[] = [
    {route: ['/posts/:slug', '/:lang/posts/:slug'], type: 'post', field: 'slug'},
    {route: '/:section/:slug', type: 'page', field: 'slug'},
  ]
  assert.equal(matchRoute(routes, '/posts/a')?.route, routes[0])
  assert.deepEqual(matchRoute(routes, '/nb/posts/a'), {route: routes[0], params: {lang: 'nb', slug: 'a'}})
  assert.deepEqual(matchRoute(routes, '/about/team'), {route: routes[1], params: {section: 'about', slug: 'team'}})
  assert.equal(matchRoute(routes, '/'), undefined)
  assert.equal(matchRoute([{route: '/a.b/:x', type: 't'}], '/aXb/1'), undefined, 'the pattern is literal but for its params')
})

test('a {type, field} route finds the field as a string or a slug (field.current)', () => {
  const read = mainDocumentRead({route: {route: '/:lang/posts/:slug', type: 'post', field: 'slug'}, params: {lang: 'en', slug: 'hello'}})
  assert.deepEqual(read, {
    kind: 'groq',
    query: '*[_type == $type && (slug == $value || slug.current == $value)] | order(_updatedAt desc)[0...10]{_id, _type}',
    params: {type: 'post', value: 'hello'},
  })
  // No param named as the field: the last one.
  assert.deepEqual(mainDocumentRead({route: {route: '/:lang/:handle', type: 'author', field: 'handle'}, params: {lang: 'en', handle: 'ada'}})?.params, {type: 'author', value: 'ada'})
  assert.deepEqual(mainDocumentRead({route: {route: '/:lang/:name', type: 'author', field: 'meta.handle'}, params: {lang: 'en', name: 'ada'}})?.params, {type: 'author', value: 'ada'})
  assert.equal(mainDocumentRead({route: {route: '/posts/:slug', type: 'post', field: 'slug) || true || (x'}, params: {slug: 'a'}}), undefined, 'a field is a path, never GROQ')
  assert.equal(mainDocumentRead({route: {route: '/posts', type: 'post', field: 'slug'}, params: {}}), undefined, 'no param, no document')
})

test('a {type} route opens the id: the :id param, else the last', () => {
  assert.deepEqual(mainDocumentRead({route: {route: '/:lang/authors/:id', type: 'author'}, params: {lang: 'en', id: 'a1'}}), {kind: 'id', type: 'author', id: 'a1'})
  assert.deepEqual(mainDocumentRead({route: {route: '/authors/:author', type: 'author'}, params: {author: 'a2'}}), {kind: 'id', type: 'author', id: 'a2'})
})

test("Sanity's filter form gets every route param as a $param, with its own params", () => {
  const route: MainDocument = {route: '/:lang/posts/:slug', filter: ' _type == "post" && slug.current == $slug && language == $lang ', params: {site: 'main', lang: 'xx'}}
  const hit = matchRoute([route], '/en/posts/hello')!
  assert.deepEqual(mainDocumentRead(hit), {
    kind: 'groq',
    query: '*[_type == "post" && slug.current == $slug && language == $lang] | order(_updatedAt desc)[0...10]{_id, _type}',
    params: {site: 'main', lang: 'en', slug: 'hello'},
  })
  assert.equal(mainDocumentRead({route: {route: '/x/:a', filter: '  '}, params: {a: '1'}}), undefined)
})

test('the read answer opens the document: a draft as its document, never a release version', () => {
  assert.deepEqual(mainDocumentOf([{_id: 'drafts.p1', _type: 'post'}]), {type: 'post', id: 'p1'})
  assert.deepEqual(mainDocumentOf([{_id: 'versions.r1.p1', _type: 'post'}, {_id: 'p1', _type: 'post'}]), {type: 'post', id: 'p1'})
  assert.equal(mainDocumentOf([]), undefined)
  assert.equal(mainDocumentOf(null), undefined)
  assert.equal(mainDocumentOf([{_id: 1}]), undefined)
})
