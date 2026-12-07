import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resolveDocumentActions, resolveDocumentBadges, type DocumentActionsResolver, type DocumentBadgesResolver} from './plugin-resolvers.ts'
import type {DocumentAction, DocumentBadge} from './plugins.ts'

// document.actions and document.badges take Sanity's (prev, context) resolver, and the older (type) form.
const feature: DocumentAction = () => ({label: 'Mark featured', onHandle: () => {}})
const badge: DocumentBadge = () => ({label: 'Featured'})
const ctx = (schemaType: string) => ({schemaType, documentId: `${schemaType}-1`})

test('a resolver dropping delete for post drops it for post only', () => {
  const noDelete: DocumentActionsResolver = (prev, {schemaType}) => (schemaType === 'post' ? prev.filter(({action}) => action !== 'delete') : prev)
  const post = resolveDocumentActions(noDelete, ctx('post'))
  assert.equal(post.builtIns.has('delete'), false)
  assert.equal(post.builtIns.has('duplicate'), true)
  assert.deepEqual(post.custom, [])
  assert.equal(resolveDocumentActions(noDelete, ctx('author')).builtIns.has('delete'), true)
})

test('a resolver gets the document id and adds its own actions after the built-ins', () => {
  const seen: string[] = []
  const add: DocumentActionsResolver = (prev, {documentId}) => (seen.push(documentId), [...prev, feature])
  const out = resolveDocumentActions(add, ctx('post'))
  assert.deepEqual(seen, ['post-1'])
  assert.deepEqual(out.custom, [feature])
  assert.equal(out.builtIns.has('discardChanges'), true)
})

test('a legacy (type) resolver still yields its actions and keeps every built-in', () => {
  const legacy: DocumentActionsResolver = (type: string) => (type === 'post' ? [feature] : [])
  const out = resolveDocumentActions(legacy, ctx('post'))
  assert.deepEqual(out.custom, [feature])
  assert.equal(out.builtIns.has('delete'), true)
  assert.deepEqual(resolveDocumentActions(legacy, ctx('author')).custom, [])
  assert.equal(resolveDocumentActions(undefined, ctx('post')).builtIns.has('delete'), true)
})

test('badges take both forms', () => {
  const sanity: DocumentBadgesResolver = (prev, {schemaType}) => (schemaType === 'post' ? [...prev, badge] : prev)
  const legacy: DocumentBadgesResolver = (type: string) => (type === 'post' ? [badge] : [])
  assert.deepEqual(resolveDocumentBadges(sanity, ctx('post')), [badge])
  assert.deepEqual(resolveDocumentBadges(sanity, ctx('author')), [])
  assert.deepEqual(resolveDocumentBadges(legacy, ctx('post')), [badge])
  assert.deepEqual(resolveDocumentBadges(undefined, ctx('post')), [])
})
