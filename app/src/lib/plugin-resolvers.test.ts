// Sanity's (prev, context) resolvers for document.actions and badges, beside the older (type) form.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {ActionsResolver, DocumentAction, DocumentBadge, DocumentContext} from './plugins.ts'
import {resolveDocumentActions, resolveDocumentBadges} from './plugin-resolvers.ts'

const feature: DocumentAction = () => ({label: 'Mark featured', onHandle: () => {}})
const noDeleteOnPost: ActionsResolver = (prev: DocumentAction[], {schemaType}: DocumentContext) => (schemaType === 'post' ? prev.filter((a) => !('action' in a && a.action === 'delete')) : prev)

test('a resolver dropping delete for post drops it for post only', () => {
  const post = resolveDocumentActions(noDeleteOnPost, {schemaType: 'post', documentId: 'p1'})
  assert.equal(post.builtins.has('delete'), false)
  assert.equal(post.builtins.has('unpublish'), true)
  assert.deepEqual(post.custom, [])
  const author = resolveDocumentActions(noDeleteOnPost, {schemaType: 'author', documentId: 'a1'})
  assert.equal(author.builtins.has('delete'), true)
})

test('a resolver adds its own actions beside the built-ins it keeps', () => {
  const r = resolveDocumentActions((prev: DocumentAction[], _ctx: DocumentContext) => [...prev, feature], {schemaType: 'post', documentId: 'p1'})
  assert.deepEqual([...r.builtins].sort(), ['delete', 'discardChanges', 'duplicate', 'unpublish'])
  assert.deepEqual(r.custom, [feature])
})

test('a legacy (type) resolver still yields its actions and keeps every built-in', () => {
  const r = resolveDocumentActions((type: string) => (type === 'post' ? [feature] : []), {schemaType: 'post', documentId: 'p1'})
  assert.deepEqual(r.custom, [feature])
  assert.equal(r.builtins.size, 4)
  assert.deepEqual(resolveDocumentActions((type: string) => (type === 'post' ? [feature] : []), {schemaType: 'author', documentId: 'a1'}).custom, [])
  assert.equal(resolveDocumentActions(undefined, {schemaType: 'post', documentId: 'p1'}).builtins.size, 4)
})

test('badges take either form', () => {
  const badge: DocumentBadge = () => ({label: 'Featured'})
  assert.deepEqual(resolveDocumentBadges((type: string) => (type === 'post' ? [badge] : []), {schemaType: 'post', documentId: 'p1'}), [badge])
  assert.deepEqual(resolveDocumentBadges((prev: DocumentBadge[], {schemaType}: DocumentContext) => (schemaType === 'post' ? [...prev, badge] : prev), {schemaType: 'author', documentId: 'a1'}), [])
})
