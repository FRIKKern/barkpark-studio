import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectorOpener, inspectorReturn} from './inspector-return.ts'

const el = (role: string | null = null, isConnected = true) => ({isConnected, role, focus() {}, getAttribute: (name: string) => (name === 'role' ? role : null)})

test('a header button that opens an inspector is its opener', () => {
  const comments = el()
  const menu = el()
  assert.equal(inspectorOpener(comments, menu), comments)
})

test('a menu item hands back its menu button, as does nothing focused', () => {
  const menu = el()
  const page = el()
  assert.equal(inspectorOpener(el('menuitem'), menu), menu)
  assert.equal(inspectorOpener(el('menuitemcheckbox'), menu), menu)
  assert.equal(inspectorOpener(page, menu, page), menu)
  assert.equal(inspectorOpener(null, menu), menu)
  assert.equal(inspectorOpener(null, null), null)
})

test('close focuses the opener while it is on the page, else the actions button', () => {
  const opener = el()
  const actions = el()
  assert.equal(inspectorReturn(opener, actions), opener)
  assert.equal(inspectorReturn(el(null, false), actions), actions)
  assert.equal(inspectorReturn(null, actions), actions)
  assert.equal(inspectorReturn(el(null, false), el(null, false)), null)
  assert.equal(inspectorReturn(undefined, undefined), null)
})
