// Sanity's intent links, read.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {parseIntent} from './intent.ts'

test('parseIntent: edit with and without type, create with a template and its parameters, junk', () => {
  assert.deepEqual(parseIntent('edit/id=post-03;type=post'), {action: 'edit', id: 'post-03', type: 'post'})
  // A stega edit link from a site's click-to-edit (Sanity's createEditUrl): the field rides along.
  assert.deepEqual(parseIntent('edit/mode=presentation;id=post-03;type=post;path=links%5B_key%3D%3D%22l1%22%5D.title'), {action: 'edit', id: 'post-03', type: 'post', path: 'links[_key=="l1"].title'})
  assert.deepEqual(parseIntent('edit/id=post-03'), {action: 'edit', id: 'post-03'})
  assert.deepEqual(parseIntent('create/template=post-by-author;type=post/eyJhdXRob3JJZCI6ImF1dGhvci1hbGFuIn0'), {action: 'create', type: 'post', template: 'post-by-author', params: {authorId: 'author-alan'}})
  assert.deepEqual(parseIntent('create/type=post'), {action: 'create', type: 'post', params: {}})
  assert.equal(parseIntent('publish/id=x'), null)
  assert.equal(parseIntent('edit/type=post'), null)
})

test('parseIntent: a create payload is UTF-8 JSON, so letters outside ASCII read back as sent', () => {
  // {"title":"Blåbær"}, UTF-8, base64url, as Sanity writes it.
  assert.deepEqual(parseIntent('create/type=post/eyJ0aXRsZSI6IkJsw6Viw6ZyIn0'), {action: 'create', type: 'post', params: {title: 'Blåbær'}})
})

test('parseIntent: a broken percent escape does not throw, the text stays as typed', () => {
  assert.deepEqual(parseIntent('edit/id=post%E0'), {action: 'edit', id: 'post%E0'})
  assert.deepEqual(parseIntent('edit/id=post-03;type=po%st'), {action: 'edit', id: 'post-03', type: 'po%st'})
})
