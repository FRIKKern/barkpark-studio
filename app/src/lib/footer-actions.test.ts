import {test} from 'node:test'
import assert from 'node:assert/strict'
import {footerActions, type FooterFlags, type FooterPerms} from './footer-actions.ts'

// The document menu in Drafts, as Sanity's: items it cannot run stay, disabled with a reason.
const t = (en: string) => en
const editor: FooterPerms = {canWrite: true, canPublish: true, canDelete: true}
const flags: FooterFlags = {single: false, copyable: true, deletable: true, duplicateGroup: false, schedulable: false, blocked: 0}
const ids = (list: {id: string}[]) => list.map((a) => a.id)

test('a published document with a draft lists Unpublish, enabled, before Discard changes', () => {
  const list = footerActions({_draft: true, _hasPublished: true}, editor, flags, t)
  assert.deepEqual(ids(list), ['duplicate', 'unpublish', 'discardChanges', 'delete'])
  assert.deepEqual(list[1], {id: 'unpublish', disabled: false, reason: undefined})
})

test('a never-published draft has Unpublish disabled: "This document is not published"', () => {
  const unpublish = footerActions({_draft: true, _hasPublished: false}, editor, flags, t).find((a) => a.id === 'unpublish')
  assert.deepEqual(unpublish, {id: 'unpublish', disabled: true, reason: 'This document is not published'})
})

test('Unpublish needs publish rights: a Contributor sees it disabled with the role reason', () => {
  const reason = 'Your role Contributor does not have permission to unpublish this document.'
  const unpublish = footerActions({_draft: false, _hasPublished: true}, {...editor, canPublish: false, unpublishReason: reason}, flags, t).find((a) => a.id === 'unpublish')
  assert.deepEqual(unpublish, {id: 'unpublish', disabled: true, reason})
})

test('a singleton leaves Unpublish out (it keeps Discard changes)', () => {
  const list = footerActions({_draft: true, _hasPublished: true}, editor, {...flags, single: true, copyable: false, deletable: false}, t)
  assert.deepEqual(ids(list), ['discardChanges'])
})

// Sanity keeps Discard changes, Duplicate and Delete in the menu, disabled with its reasons.
test('a never-published draft has Discard changes disabled: "This document is not published"', () => {
  const discard = footerActions({_draft: true, _hasPublished: false}, editor, flags, t).find((a) => a.id === 'discardChanges')
  assert.deepEqual(discard, {id: 'discardChanges', disabled: true, reason: 'This document is not published'})
})

test('a published document with no draft leaves Discard changes out, as Sanity', () => {
  assert.deepEqual(ids(footerActions({_draft: false, _hasPublished: true}, editor, flags, t)), ['duplicate', 'unpublish', 'delete'])
})

test('a new unsaved document has Duplicate and Delete disabled with their reasons, and no Discard changes', () => {
  const list = footerActions({_draft: true, _hasPublished: false}, editor, {...flags, unsaved: true, duplicateGroup: true}, t)
  const nothing = 'This document doesn\'t yet exist so there\'s nothing to duplicate'
  assert.deepEqual(list, [
    {id: 'duplicate', disabled: true, reason: nothing},
    {id: 'duplicateGroup', disabled: true, reason: nothing},
    {id: 'unpublish', disabled: true, reason: 'This document is not published'},
    {id: 'delete', disabled: true, reason: 'This document doesn\'t yet exist or is already deleted'},
  ])
})
