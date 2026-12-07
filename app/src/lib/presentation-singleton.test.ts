import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mainDocumentLookup, matchRoute} from './presentation-routes.ts'

test('a route with a type and no params finds that type\'s single document', () => {
  assert.deepEqual(mainDocumentLookup(matchRoute([{route: '/', type: 'home'}], '/')!), {groq: {filter: '_type == $bpType', params: {bpType: 'home'}}})
  assert.deepEqual(mainDocumentLookup(matchRoute([{route: '/about', type: 'aboutPage'}], '/about/')!), {groq: {filter: '_type == $bpType', params: {bpType: 'aboutPage'}}})
})

test('a route with an id param still finds the document by id', () => {
  assert.deepEqual(mainDocumentLookup(matchRoute([{route: '/authors/:id', type: 'author'}], '/authors/x')!), {type: 'author', id: 'x'})
})
