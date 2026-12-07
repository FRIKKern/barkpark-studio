import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import {join} from 'node:path'
import {SHORTCUTS, ariaKeys, shortcutCaps} from './shortcuts.ts'

// Help > Keyboard shortcuts lists what the studio binds, in this platform's caps.
const all = SHORTCUTS.flatMap((g) => g.shortcuts)
const find = (label: string) => all.find((s) => s.label === label)!

test('the table lists search, the document shortcuts and Mod+Enter', () => {
  assert.deepEqual(SHORTCUTS.map((g) => g.title), ['Global', 'Document', 'Editing', 'Tools'])
  for (const keys of ['Mod+K', 'Ctrl+Alt+P', 'Ctrl+Alt+I', 'Ctrl+Alt+O', 'Ctrl+Alt+D', 'Mod+Enter'])
    assert.ok(all.some((s) => s.keys === keys), keys)
})

test('each entry renders as caps for the platform: Cmd and Option on a Mac', () => {
  for (const s of all) {
    for (const platform of ['MacIntel', 'Win32']) {
      const caps = shortcutCaps(s.keys, platform)
      assert.ok(caps.length > 0, s.label)
      assert.ok(!caps.includes('Mod'), `${s.label} on ${platform}`)
    }
  }
  assert.deepEqual(shortcutCaps('Mod+K', 'MacIntel'), ['Cmd', 'K'])
  assert.deepEqual(shortcutCaps('Mod+K', 'Win32'), ['Ctrl', 'K'])
  assert.deepEqual(shortcutCaps('Ctrl+Alt+P', 'MacIntel'), ['Ctrl', 'Option', 'P'])
  assert.deepEqual(shortcutCaps('Ctrl+Alt+P', 'Linux x86_64'), ['Ctrl', 'Alt', 'P'])
  assert.deepEqual(shortcutCaps('Mod+Enter', 'MacIntel'), ['Cmd', 'Enter'])
  assert.deepEqual(shortcutCaps('/', 'Win32'), ['/'])
})

test('ariaKeys writes a shortcut as aria-keyshortcuts does', () => {
  assert.equal(ariaKeys('Mod+K'), 'Control+K Meta+K')
  assert.equal(ariaKeys('Ctrl+Alt+D'), 'Control+Alt+D')
  assert.equal(ariaKeys('/'), '/')
})

// The listed bindings are the ones the components announce: a renamed binding fails here.
test('the listed bindings match the aria-keyshortcuts in the components', () => {
  const read = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), 'utf8')
  const announced = (f: string) => [...read(f).matchAll(/aria-keyshortcuts="([^"]+)"/g)].map((m) => m[1])
  const where: Record<string, string> = {
    Search: 'Search.tsx',
    Publish: 'DocumentPane.tsx',
    Inspect: 'DocHeaderMenu.tsx',
    'Open preview': 'DocHeaderMenu.tsx',
    Delete: 'DocumentPane.tsx',
    'Expand editor': 'Fields.tsx',
    'Fetch in Vision': 'Vision.tsx',
    'Search media': 'MediaLibrary.tsx',
    'Comment on the selected text': 'InlineComments.tsx',
  }
  for (const [label, file] of Object.entries(where)) assert.ok(announced(file).includes(ariaKeys(find(label).keys)), `${label} in ${file}`)
  // Save has no element to announce it; its handler names the key.
  assert.match(read('Structure.tsx'), /e\.key\.toLowerCase\(\) !== 's'/)
  // The comment key is tested in comments.test.ts; both inline comment kinds listen for it.
  for (const f of ['InlineComments.tsx', 'PtInlineComments.tsx']) assert.match(read(f), /startsInlineComment\(e, /, f)
})

test('every title and label has its Norwegian', async () => {
  const dir = new URL('../i18n/nb', import.meta.url).pathname
  const NB: Record<string, string> = {}
  for (const f of readdirSync(dir)) Object.assign(NB, (await import(join(dir, f))).default)
  for (const s of [...SHORTCUTS.map((g) => g.title), ...all.map((s) => s.label)]) assert.ok(s in NB, s)
})
