// A Freeform body's batch that hangs, or goes again after the network came back, shows in the
// document's footer as a field's would: "taking longer than usual", "back online". The rule that
// joins the canvas's word to the form's own save state (lib/canvas-save.ts, useSaveState).
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {canvasSnap, footerSnap} from './canvas-save.ts'

const saved = {state: 'saved'}
const saving = {state: 'saving'}

test('the canvas says what is worst: refused, then offline, then stalled, then recovering', () => {
  const refused = {state: 'refused', error: 'read-only'}
  assert.equal(canvasSnap(refused, true, ['stalled']), refused)
  assert.equal(canvasSnap(undefined, true, ['stalled'])?.state, 'offline')
  assert.equal(canvasSnap(undefined, false, ['recovering', 'stalled'])?.state, 'stalled')
  assert.equal(canvasSnap(undefined, false, ['recovering'])?.state, 'recovering')
  assert.equal(canvasSnap(undefined, false, []), undefined)
  // The same object each time: useSyncExternalStore's snapshot must not change on its own.
  assert.equal(canvasSnap(undefined, false, ['stalled']), canvasSnap(undefined, false, ['stalled']))
})

test('own saved plus canvas stalled gives stalled; own saving too', () => {
  const stalled = canvasSnap(undefined, false, ['stalled'])
  assert.equal(footerSnap(saved, stalled).state, 'stalled')
  assert.equal(footerSnap(saving, stalled).state, 'stalled')
})

test('canvas recovering while own saved says back online', () => {
  assert.equal(footerSnap(saved, canvasSnap(undefined, false, ['recovering'])).state, 'recovering')
})

test("the form's own trouble wins over the canvas's", () => {
  const error = {state: 'error', error: 'boom'}
  assert.equal(footerSnap(error, canvasSnap(undefined, false, ['stalled'])), error)
  assert.equal(footerSnap({state: 'signedOut'}, canvasSnap(undefined, true, [])).state, 'signedOut')
  assert.equal(footerSnap({state: 'stalled'}, canvasSnap(undefined, false, ['recovering'])).state, 'stalled')
})

test('nothing from the canvas leaves the form as it is', () => {
  assert.equal(footerSnap(saved, undefined), saved)
  assert.equal(footerSnap(saving, canvasSnap(undefined, false, [])), saving)
})
