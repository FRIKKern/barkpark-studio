import {test} from 'node:test'
import assert from 'node:assert/strict'
import {narrowTabAfter} from './presentation-narrow.ts'

// J59 at phone width: a tap on an outlined value opens its field in the document panel,
// which is hidden while the page tab shows; the tab has to follow or the tap does nothing.
test('a pane opened from the page shows the document tab', () => {
  assert.equal(narrowTabAfter('preview', {type: 'open pane'}), 'content')
  assert.equal(narrowTabAfter('content', {type: 'open pane'}), 'content')
})

test('a clicked tab is shown', () => {
  assert.equal(narrowTabAfter('preview', {type: 'click', tab: 'content'}), 'content')
  assert.equal(narrowTabAfter('content', {type: 'click', tab: 'preview'}), 'preview')
})

test('the arrows move between the two tabs and wrap; other keys do nothing', () => {
  assert.equal(narrowTabAfter('preview', {type: 'key', key: 'ArrowRight'}), 'content')
  assert.equal(narrowTabAfter('content', {type: 'key', key: 'ArrowRight'}), 'preview')
  assert.equal(narrowTabAfter('content', {type: 'key', key: 'ArrowLeft'}), 'preview')
  assert.equal(narrowTabAfter('preview', {type: 'key', key: 'ArrowLeft'}), 'content')
  assert.equal(narrowTabAfter('content', {type: 'key', key: 'Home'}), 'preview')
  assert.equal(narrowTabAfter('preview', {type: 'key', key: 'End'}), 'content')
  assert.equal(narrowTabAfter('preview', {type: 'key', key: 'Enter'}), 'preview')
})
