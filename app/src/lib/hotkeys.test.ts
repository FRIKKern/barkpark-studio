import {test} from 'node:test'
import assert from 'node:assert/strict'
import {keyCaps, matchesHotkey, modFor, shortcutCaps, tipKeys} from './hotkeys.ts'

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

// J65: a plugin action's `shortcut` runs it from the keyboard. Its key is read by `code`:
// Option changes `key` on a Mac (Option+F types ƒ).
test("an action's shortcut matches its keys by code, with exactly its modifiers", () => {
  assert.equal(matchesHotkey('Ctrl+Alt+F', {ctrlKey: true, altKey: true, code: 'KeyF', key: 'ƒ'}, 'MacIntel'), true)
  assert.equal(matchesHotkey('Ctrl+Alt+F', {ctrlKey: true, altKey: true, shiftKey: true, code: 'KeyF', key: 'F'}, 'Win32'), false)
  assert.equal(matchesHotkey('Ctrl+Alt+F', {ctrlKey: true, code: 'KeyF', key: 'f'}, 'Win32'), false)
  assert.equal(matchesHotkey('Ctrl+Alt+F', {ctrlKey: true, altKey: true, code: 'KeyG', key: 'g'}, 'Win32'), false)
  assert.equal(matchesHotkey('mod+k', {metaKey: true, code: 'KeyK', key: 'k'}, 'MacIntel'), true)
  assert.equal(matchesHotkey('mod+k', {ctrlKey: true, code: 'KeyK', key: 'k'}, 'MacIntel'), false)
  assert.equal(matchesHotkey('mod+k', {ctrlKey: true, code: 'KeyK', key: 'k'}, 'Win32'), true)
  assert.equal(matchesHotkey('mod+shift+k', {ctrlKey: true, shiftKey: true, code: 'KeyK', key: 'K'}, 'Win32'), true)
  assert.equal(matchesHotkey('Ctrl+1', {ctrlKey: true, code: 'Digit1', key: '1'}, 'Win32'), true)
  assert.equal(matchesHotkey('Ctrl+Enter', {ctrlKey: true, code: 'Enter', key: 'Enter'}, 'Win32'), true)
  assert.equal(matchesHotkey('Ctrl+Alt', {ctrlKey: true, altKey: true, code: 'AltLeft', key: 'Alt'}, 'Win32'), false)
})

test("an action's shortcut shows as this platform's key caps", () => {
  assert.deepEqual(shortcutCaps('Ctrl+Alt+F', 'MacIntel'), ['Ctrl', 'Option', 'F'])
  assert.deepEqual(shortcutCaps('Ctrl+Alt+F', 'Win32'), ['Ctrl', 'Alt', 'F'])
  assert.deepEqual(shortcutCaps('mod+shift+k', 'MacIntel'), ['Cmd', 'Shift', 'K'])
  assert.deepEqual(shortcutCaps('mod+shift+k', 'Win32'), ['Ctrl', 'Shift', 'K'])
  assert.deepEqual(shortcutCaps('ctrl+enter', 'Linux x86_64'), ['Ctrl', 'Enter'])
})
