// A new document opens in Drafts: a list's + (or Duplicate) under ?perspective=published
// must not land on the empty read-only published stub.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {newDocHref, withPerspective} from './perspective-href.ts'

const doc = '/structure/post;new-id%2Ctemplate%3Dpost'

test('a pane href keeps the published perspective', () => {
  assert.equal(withPerspective(doc, true), `${doc}?perspective=published`)
  assert.equal(withPerspective(doc, false), doc)
})

test('a new document leaves the published perspective for drafts', () => {
  assert.equal(withPerspective(newDocHref(doc), true), doc)
  assert.equal(withPerspective(newDocHref(doc), false), doc)
})

test('a new document keeps the rest of its query and inline changes', () => {
  assert.equal(withPerspective(newDocHref(`${doc}?inspect=on`), true), `${doc}?inspect=on`)
  assert.equal(withPerspective(newDocHref(doc), true, true), `${doc}?displayInlineChanges=true`)
})

test('a new document overrides a perspective already in the href', () => {
  assert.equal(withPerspective(newDocHref(`${doc}?perspective=published`), true), doc)
})
