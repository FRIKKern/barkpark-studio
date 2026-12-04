import {test} from 'node:test'
import assert from 'node:assert/strict'
import {footerActions, type FooterFlags, type FooterPerms} from './footer-actions.ts'

// The document menu in Drafts offers Sanity's Unpublish, disabled with a reason until published.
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
