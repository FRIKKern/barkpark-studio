import {test} from 'node:test'
import assert from 'node:assert/strict'
import {keyCaps, modFor, tipKeys} from './hotkeys.ts'

// J57: the body toolbar's tooltips name the canvas's shortcuts with this platform's Mod key,
// one cap per key (a key text with no '+' drew one cap for 'Shift Enter').
test('Mod is Cmd on Apple, Ctrl elsewhere', () => {
  assert.equal(modFor('MacIntel'), 'Cmd')
  assert.equal(modFor('iPhone'), 'Cmd')
  assert.equal(modFor('Win32'), 'Ctrl')
  assert.equal(modFor('Linux x86_64'), 'Ctrl')
  assert.equal(modFor(''), 'Ctrl')
})

test('a hotkey becomes the tooltip keys for the platform', () => {
  assert.equal(tipKeys('Mod+B', 'Win32'), 'Ctrl+B')
  assert.equal(tipKeys('Mod+b', 'MacIntel'), 'Cmd+B')
  assert.equal(tipKeys('Mod+Shift+s', 'Linux x86_64'), 'Ctrl+Shift+S')
  assert.equal(tipKeys('Shift+Enter', 'MacIntel'), 'Shift+Enter')
})

test('tooltip keys split into one cap per key', () => {
  assert.deepEqual(keyCaps(tipKeys('Mod+B', 'Win32')), ['Ctrl', 'B'])
  assert.deepEqual(keyCaps(tipKeys('Mod+I', 'MacIntel')), ['Cmd', 'I'])
  assert.deepEqual(keyCaps('Shift+Enter'), ['Shift', 'Enter'])
  assert.deepEqual(keyCaps('Esc'), ['Esc'])
  assert.deepEqual(keyCaps(' Ctrl + K '), ['Ctrl', 'K'])
})
