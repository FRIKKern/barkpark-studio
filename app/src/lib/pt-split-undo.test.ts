import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, beforeEach, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {PtBlock} from './pt-value.ts'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/'})
const globals = globalThis as Record<string, unknown>
const browser = win as unknown as Record<string, unknown>
const apple = /Mac|iPod|iPhone|iPad/.test(win.navigator.userAgent)
Object.defineProperty(win, 'TextEvent', {value: win.Event})

for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = browser[name]
}
for (const [name, value] of Object.entries({window: win, document: win.document, getSelection: win.getSelection, requestAnimationFrame: win.requestAnimationFrame, cancelAnimationFrame: win.cancelAnimationFrame, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
// The plain text paste converter also looks for Word and Google Docs markup.
;(Object.getPrototypeOf(new win.DOMParser().parseFromString('<p></p>', 'text/html')) as {evaluate: unknown}).evaluate = () => ({iterateNext: () => null})
after(() => win.happyDOM.close())
beforeEach((t) => {
  assert.ok('mock' in t)
  t.mock.timers.enable({apis: ['Date', 'setInterval', 'setTimeout'], now: Date.now()})
  // Node 22's mock leaves timers without a delay behind earlier timers in its queue.
  const mockedTimeout = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (callback: (...args: unknown[]) => void, delay = 1, ...args: unknown[]) =>
    mockedTimeout(callback, delay, ...args))
})

const {default: PortableTextInput} = await import('../components/PortableTextInput.tsx')
const {DocIdContext} = await import('../components/doc-ids.ts')
const {EditPathContext} = await import('../components/Fields.tsx')
const {schemasQuery} = await import('./data.ts')
const {getPath, setPath} = await import('./paths.ts')
const {stableRedoKeys} = await import('./pt-split-undo.ts')
const {createRoot} = await import('react-dom/client')

const ID = 'undo-split-paste'
const field = {name: 'body', type: 'richText', format: 'portableText'} as const
const block = (key: string, text: string) => ({_type: 'block', _key: key, style: 'normal', markDefs: [], children: [{_type: 'span', _key: `${key}s`, text, marks: []}]})
const texts = (body: PtBlock[]) => body.map((b) => (b.children as {text: string}[]).map((c) => c.text).join(''))
async function tick(t: TestContext, ms: number) {
  // Let React commit between clock advances and drain HappyDOM's animation frames.
  for (let elapsed = 0; elapsed < ms; elapsed += 20) {
    await act(async () => {
      t.mock.timers.tick(Math.min(ms - elapsed, 20))
      await new Promise<void>((resolve) => win.requestAnimationFrame(() => resolve()))
    })
  }
}

async function until(t: TestContext, check: () => void) {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    try {
      return check()
    } catch {
      await tick(t, 20)
    }
  }
  check()
}

const initial = [block('p0', 'Kettle on.'), block('p1', 'Start text'), block('p2', 'Cups out.')]

function setup(t: TestContext, body: PtBlock[] = initial) {
  let stored: {body: PtBlock[]} = {body}
  let writes = 0
  const mount = async () => {
    const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
    qc.setQueryData(schemasQuery.queryKey, [])
    const box = win.document.createElement('div')
    win.document.body.append(box)
    const root = createRoot(box as unknown as HTMLElement)
    t.after(async () => {
      await act(async () => root.unmount())
      qc.clear()
      box.remove()
    })
    const write = (path: string, value: unknown) => {
      const now = qc.getQueryData<{body: PtBlock[]}>(['doc', ID])!
      const next = typeof value === 'function' ? value(getPath(now, path)) : value
      writes++
      stored = setPath(stored, path, next)
      qc.setQueryData(['doc', ID], stored)
    }
    const hear = () => qc.setQueryData(['doc', ID], stored)
    const draw = async () => {
      hear()
      const input = h(PortableTextInput, {
        id: 'body', field, value: stored.body, onChange: (v) => write('body', v),
        openRef: () => ({href: '', selected: false, active: false}),
      })
      const doc = h(DocIdContext.Provider, {value: ID}, h(EditPathContext.Provider, {value: write}, input))
      await act(async () => root.render(h(QueryClientProvider, {client: qc}, doc)))
    }
    await draw()
    await until(t, () => assert.ok(box.querySelector('.pt-input[data-ready]')))
    const editable = () => box.querySelector<InstanceType<typeof win.HTMLElement>>('[contenteditable="true"]')!
    const select = async (text: string, offset: number, endText: string, end: number) => {
      // Finish the editor's previous DOM selection update before simulating a user selection.
      await tick(t, 1)
      await act(async () => {
        const el = editable()
        el.focus()
        const point = (text: string, at: number) => {
          const leaves = [...el.querySelectorAll('[data-pt-text]')]
          const span = leaves.find((e) => e.textContent === text) ?? leaves.find((e) => e.textContent!.includes(text))
          assert.ok(span, `could not select ${JSON.stringify(text)} in ${JSON.stringify(shown())}`)
          return [span.firstChild!, span.textContent!.indexOf(text) + at] as const
        }
        win.getSelection()!.setBaseAndExtent(...point(text, offset), ...point(endText, end))
        win.document.dispatchEvent(new win.Event('selectionchange'))
      })
      // The editor throttles DOM selection changes to one per 100 ms.
      await tick(t, 100)
    }
    const caret = (text: string, offset: number, end = offset) => select(text, offset, text, end)
    const paste = (text: string, type = 'text/plain') => act(async () => {
      const data = new win.DataTransfer()
      data.setData(type, text)
      editable().dispatchEvent(new win.ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}))
    })
    const deleteForward = () => act(async () => {
      editable().dispatchEvent(new win.KeyboardEvent('keydown', {key: 'Delete', code: 'Delete', bubbles: true, cancelable: true}))
    })
    const type = (text: string) => act(async () => {
      // React synthesizes beforeinput from textInput in this DOM, which has no native target ranges.
      const event = new win.Event('textInput', {bubbles: true, cancelable: true})
      Object.defineProperty(event, 'data', {value: text})
      editable().dispatchEvent(event)
      assert.ok(event.defaultPrevented, `editor did not handle ${JSON.stringify(text)}`)
    })
    const history = (redo = false) => act(async () => {
      editable().dispatchEvent(new win.KeyboardEvent('keydown', {key: 'z', code: 'KeyZ', ctrlKey: !apple, metaKey: apple, shiftKey: redo, bubbles: true, cancelable: true}))
    })
    const shown = () => [...(editable()?.children ?? [])].map((el) => el.textContent!.replaceAll('\uFEFF', ''))
    const chip = (key: string) => editable().querySelector(`[data-key="${key}"].pt-inline-object`)?.closest('[data-pt-block]')
    return {draw, hear, select, caret, paste, deleteForward, type, history, shown, chip}
  }
  const updateBody = (update: (body: PtBlock[]) => PtBlock[]) => { stored = {body: update(stored.body)} }
  const addWords = (index: number, {prefix = '', suffix = ' one two three'} = {}) => {
    const item = stored.body[index]!
    const span = (item.children as {_key: string; text: string}[]).at(-1)!
    const path = `body[_key=="${item._key}"].children[_key=="${span._key}"].text`
    stored = setPath(stored, path, prefix + span.text + suffix)
  }
  const storedText = () => texts(stored.body)
  const expectText = (editor: Awaited<ReturnType<typeof mount>>, want: string[]) => until(t, () => {
    assert.deepEqual(storedText(), want, 'stored text')
    assert.deepEqual(editor.shown(), want, 'text in the editor that pasted')
  })
  return {mount, addWords, updateBody, storedText, expectText, writes: () => writes, keys: () => stored.body.map((block) => block._key), body: () => stored.body}
}

test('redo keeps the same keys as the weighted LCS for small permutations', () => {
  function permutations(keys: string[]): string[][] {
    if (!keys.length) return [[]]
    return keys.flatMap((key) => permutations(keys.filter((other) => other !== key)).map((rest) => [key, ...rest]))
  }

  const candidates = ['Before', 'Other', 'Next', 'Last', 'After']
  const n = candidates.length
  assert.deepEqual(stableRedoKeys([], [], () => true), [])
  for (const live of permutations(candidates)) {
    for (let mask = 0; mask < 2 ** n; mask++) {
      const ordinary = (key: string) => Boolean(mask & (1 << candidates.indexOf(key)))
      // The former quadratic diff, restricted to the same unique keys in both orders.
      const scores = Array.from({length: n + 1}, () => Array<number>(n + 1).fill(0))
      for (let i = n - 1; i >= 0; i--) {
        const keep = n + 1 + Number(ordinary(candidates[i]!))
        for (let j = n - 1; j >= 0; j--) {
          scores[i]![j] = candidates[i] === live[j] ? keep + scores[i + 1]![j + 1]!
            : Math.max(scores[i + 1]![j]!, scores[i]![j + 1]!)
        }
      }
      const expected: string[] = []
      for (let i = 0, j = 0; i < n && j < n; ) {
        if (candidates[i] === live[j]) {
          expected.push(live[j]!)
          i++
          j++
        } else if (scores[i + 1]![j]! >= scores[i]![j + 1]!) i++
        else j++
      }
      assert.deepEqual(stableRedoKeys(candidates, live, ordinary), expected, `live: ${live.join(', ')}, ordinary mask: ${mask}`)
    }
  }
})

test('redo finds stable keys across a gap reorder in 2,048 shared keys', () => {
  const anchors = Array.from({length: 2046}, (_, i) => `anchor-${i}`)
  const gaps = ['Before', 'Other']
  const candidates = [...anchors.slice(0, 1024), ...gaps, ...anchors.slice(1024)]
  const live = [...anchors, ...gaps]
  const ordinary = (key: string) => key.startsWith('anchor-')
  const start = performance.now()
  const stable = stableRedoKeys(candidates, live, ordinary)
  const elapsed = performance.now() - start
  assert.deepEqual(stable, anchors)
  assert.ok(elapsed < 50, `finding stable keys took ${elapsed.toFixed(2)} ms`)
})

for (const order of ['split first', 'words first']) test(`undo a split paste with another editor’s words (${order})`, async (t) => {
  const {mount, storedText, expectText} = setup(t)
  const a = await mount()
  const b = await mount()

  if (order === 'split first') {
    await b.caret('Start text', 0)
    await b.paste('x\n\ny\n\nz ')
    await until(t, () => assert.deepEqual(storedText(), ['Kettle on.', 'x', 'y', 'zStart text', 'Cups out.']))
    await b.draw()
    await a.draw()
    await until(t, () => assert.deepEqual(a.shown(), ['Kettle on.', 'x', 'y', 'zStart text', 'Cups out.']))
    await a.caret('zStart text', 'zStart text'.length)
    await a.paste(' one two three')
    await until(t, () => assert.deepEqual(storedText(), ['Kettle on.', 'x', 'y', 'zStart textone two three', 'Cups out.']))
    await b.caret('zStart text', 'zStart text'.length)
    await b.draw()
  } else {
    await a.caret('Start text', 'Start text'.length)
    await a.paste(' one two three')
    await until(t, () => assert.deepEqual(storedText(), ['Kettle on.', 'Start textone two three', 'Cups out.']))
    await b.caret('Start text', 0)
    b.hear() // The save can see A's words before B's editor draws them.
    await b.paste('x\n\ny\n\nz ')
  }
  const split = ['Kettle on.', 'x', 'y', 'zStart textone two three', 'Cups out.']
  const undone = ['Kettle on.', 'Start textone two three', 'Cups out.']
  await expectText(b, split)
  await b.history()
  await expectText(b, undone)
  await b.history(true)
  await expectText(b, split)
  await b.history()
  await expectText(b, undone)
})

test('paste a replacement before the split undo is saved', async (t) => {
  const {mount, addWords, expectText, writes} = setup(t)
  const editor = await mount()
  await editor.caret('Start text', 0)
  await editor.paste('x\n\ny\n\nz ')
  await expectText(editor, ['Kettle on.', 'x', 'y', 'zStart text', 'Cups out.'])
  addWords(3)
  await editor.draw()
  await expectText(editor, ['Kettle on.', 'x', 'y', 'zStart text one two three', 'Cups out.'])

  const before = writes()
  await editor.history()
  await editor.caret('Start text', 0)
  await editor.paste('!')
  assert.equal(writes(), before, 'both edits are waiting for the same save')
  await expectText(editor, ['Kettle on.', '!Start text one two three', 'Cups out.'])
  assert.equal(writes(), before + 1)
})

test('undo a split and an earlier edit before the split undo is saved', async (t) => {
  const {mount, addWords, expectText, writes} = setup(t)
  const editor = await mount()
  await editor.caret('Kettle on.', 0)
  await editor.paste('Now ')
  await expectText(editor, ['NowKettle on.', 'Start text', 'Cups out.'])
  await editor.caret('Start text', 0)
  addWords(1)
  editor.hear() // The words are in storage when the split is saved.
  await editor.paste('x\n\ny\n\nz ')
  await expectText(editor, ['NowKettle on.', 'x', 'y', 'zStart text one two three', 'Cups out.'])

  const before = writes()
  await editor.history()
  await tick(t, 100)
  await editor.history()
  assert.equal(writes(), before, 'both undos are waiting for the same save')
  await expectText(editor, ['Kettle on.', 'Start text one two three', 'Cups out.'])
  assert.equal(writes(), before + 1)
})

for (const actions of [2, 4]) test(`undo and redo a split ${actions === 2 ? 'once' : 'twice'} before saving`, async (t) => {
  const {mount, addWords, expectText, writes} = setup(t)
  const editor = await mount()
  await editor.caret('Start text', 0)
  await editor.paste('x\n\ny\n\nz ')
  await expectText(editor, ['Kettle on.', 'x', 'y', 'zStart text', 'Cups out.'])
  addWords(3)
  await editor.draw()
  const split = ['Kettle on.', 'x', 'y', 'zStart text one two three', 'Cups out.']
  await expectText(editor, split)

  const before = writes()
  for (let i = 0; i < actions; i++) {
    if (i > 0) await tick(t, 100)
    await editor.history(i % 2 === 1)
  }
  assert.equal(writes(), before, 'all history actions are waiting for the same save')
  await tick(t, 1100)
  assert.equal(writes(), before, 'the split stayed in place')
  await expectText(editor, split)
})

test('undo, redo and undo a split before saving any of them', async (t) => {
  const {mount, addWords, expectText, writes} = setup(t)
  const editor = await mount()
  await editor.caret('Start text', 0)
  await editor.paste('x\n\ny\n\nz ')
  await expectText(editor, ['Kettle on.', 'x', 'y', 'zStart text', 'Cups out.'])
  addWords(3)
  await editor.draw()
  await expectText(editor, ['Kettle on.', 'x', 'y', 'zStart text one two three', 'Cups out.'])

  const before = writes()
  await editor.history()
  await tick(t, 100)
  await editor.history(true)
  await tick(t, 100)
  await editor.history()
  assert.equal(writes(), before, 'all three steps are waiting for the same save')
  await expectText(editor, ['Kettle on.', 'Start text one two three', 'Cups out.'])
  assert.equal(writes(), before + 1)
})

for (const {middle, prefix} of [
  {middle: [], prefix: ''},
  {middle: [], prefix: 'Fresh '},
  {middle: [block('middle', 'Glasses out.')], prefix: 'Fresh '},
]) test(`undo a split paste across ${middle.length ? 'three' : 'two'} paragraphs with words added at ${prefix ? 'both ends' : 'the end'}`, async (t) => {
  const body = [...initial.slice(0, 2), ...middle, initial[2]!]
  const {mount, addWords, expectText, keys} = setup(t, body)
  const editor = await mount()
  await editor.select('Start text', 5, 'Cups out.', 4)
  await editor.paste('x\n\ny\n\nz')
  await expectText(editor, ['Kettle on.', 'Startx', 'y', 'z out.'])
  const splitKeys = keys()
  if (prefix) addWords(1, {prefix, suffix: ''})
  addWords(3)
  await editor.draw()
  const split = ['Kettle on.', prefix + 'Startx', 'y', 'z out. one two three']
  await expectText(editor, split)

  await editor.history()
  await expectText(editor, ['Kettle on.', prefix + 'Start text', ...texts(middle), 'Cups out. one two three'])
  assert.deepEqual(keys(), body.map((b) => b._key))
  await editor.history(true)
  await expectText(editor, split)
  assert.deepEqual(keys(), splitKeys)
})

test('undo two nested split pastes before either is saved', async (t) => {
  const {mount, addWords, expectText, writes} = setup(t)
  const editor = await mount()
  await editor.caret('Start text', 0)
  await editor.paste('x\n\ny\n\nz')
  await expectText(editor, ['Kettle on.', 'x', 'y', 'zStart text', 'Cups out.'])
  await editor.caret('zStart text', 0)
  await editor.paste('l\n\nm')
  await expectText(editor, ['Kettle on.', 'x', 'y', 'l', 'mzStart text', 'Cups out.'])
  addWords(4)
  await editor.draw()
  await expectText(editor, ['Kettle on.', 'x', 'y', 'l', 'mzStart text one two three', 'Cups out.'])

  const before = writes()
  await editor.history()
  await tick(t, 100)
  await editor.history()
  assert.equal(writes(), before, 'both undos are waiting for the same save')
  await expectText(editor, ['Kettle on.', 'Start text one two three', 'Cups out.'])
  assert.equal(writes(), before + 1)
})

for (const wait of [false, true]) test(`replace text ${wait ? 'after' : 'before'} the split undo saves`, async (t) => {
  const {mount, addWords, expectText, writes} = setup(t)
  const editor = await mount()
  await editor.caret('Start text', 0)
  await editor.paste('x\n\ny\n\nz ')
  await expectText(editor, ['Kettle on.', 'x', 'y', 'zStart text', 'Cups out.'])
  addWords(3)
  await editor.draw()
  await expectText(editor, ['Kettle on.', 'x', 'y', 'zStart text one two three', 'Cups out.'])

  await editor.history()
  if (wait) await expectText(editor, ['Kettle on.', 'Start text one two three', 'Cups out.'])
  const before = writes()
  await editor.caret(wait ? 'Start text one two three' : 'Start text', 0, 'Start text'.length)
  await editor.paste('Replacement.')
  assert.equal(writes(), before, 'the replacement is waiting to save')
  await expectText(editor, ['Kettle on.', 'Replacement. one two three', 'Cups out.'])
  assert.equal(writes(), before + 1)
})

for (const {name, replacement, prefix, expected} of [
  {name: 'with two paragraphs', replacement: 'First.\n\nReplacement.', prefix: '', expected: ['First.', 'Replacement. one two three']},
  {name: 'with words that also came from another editor', replacement: 'Start text one two three', prefix: '', expected: ['Start text one two three one two three']},
  {name: 'with words added before and after the selection', replacement: 'Replacement.', prefix: 'Fresh ', expected: ['Fresh Replacement. one two three']},
]) {
  for (const wait of [true, false]) test(`paste a replacement ${name} ${wait ? 'after' : 'before'} undo saves`, async (t) => {
    const {mount, addWords, expectText, writes} = setup(t, [block('p1', 'Start text')])
    const editor = await mount()
    await editor.caret('Start text', 0)
    await editor.paste('x\n\ny\n\nz')
    await expectText(editor, ['x', 'y', 'zStart text'])
    if (prefix) addWords(0, {prefix, suffix: ''})
    addWords(2)
    await editor.draw()
    await expectText(editor, [prefix + 'x', 'y', 'zStart text one two three'])

    const before = writes()
    await editor.history()
    const restored = prefix + 'Start text one two three'
    if (wait) await expectText(editor, [restored])
    const text = wait ? restored : 'Start text'
    const offset = wait ? prefix.length : 0
    await editor.caret(text, offset, offset + 'Start text'.length)
    await editor.paste(replacement)
    assert.equal(writes(), before + Number(wait), 'the replacement is waiting to save')
    await expectText(editor, expected)
    assert.equal(writes(), before + Number(wait) + 1)
  })
}

for (const wait of [true, false]) test(`a replacement can remove a restored paragraph ${wait ? 'after' : 'before'} undo saves`, async (t) => {
  const {mount, addWords, expectText, writes, keys} = setup(t)
  const editor = await mount()
  await editor.select('Start text', 5, 'Cups out.', 4)
  await editor.paste('x\n\ny\n\nz')
  await expectText(editor, ['Kettle on.', 'Startx', 'y', 'z out.'])
  addWords(3)
  await editor.draw()
  await expectText(editor, ['Kettle on.', 'Startx', 'y', 'z out. one two three'])

  const before = writes()
  await editor.history()
  if (wait) await expectText(editor, ['Kettle on.', 'Start text', 'Cups out. one two three'])
  await editor.select('Start text', 0, 'Cups out.', 'Cups out.'.length)
  await editor.paste('Replacement.')
  assert.equal(writes(), before + Number(wait), 'the replacement is waiting to save')
  await expectText(editor, ['Kettle on.', 'Replacement. one two three'])
  assert.equal(writes(), before + Number(wait) + 1)
  // The paragraph holding the unselected suffix is the one left by the replacement.
  assert.deepEqual(keys(), ['p0', 'p2'])
})

for (const {name, end, tail} of [
  {name: 'in the middle of a block', end: 5, tail: 'z text'},
  {name: 'over selected text', end: 10, tail: 'z'},
]) test(`undo a split paste ${name}`, async (t) => {
  const {mount, addWords, expectText} = setup(t)
  const editor = await mount()
  await editor.caret('Start text', 5, end)
  await editor.paste('x\n\ny\n\nz')
  await expectText(editor, ['Kettle on.', 'Startx', 'y', tail, 'Cups out.'])
  addWords(3)
  await editor.draw()
  const split = ['Kettle on.', 'Startx', 'y', tail + ' one two three', 'Cups out.']
  const undone = ['Kettle on.', 'Start text one two three', 'Cups out.']
  await expectText(editor, split)
  await editor.history()
  await expectText(editor, undone)
  if (end === 5) {
    await editor.history(true)
    await expectText(editor, split)
    await editor.history()
    await expectText(editor, undone)
  }
})

type TestEditor = Awaited<ReturnType<ReturnType<typeof setup>['mount']>>

for (const typed of ['', '!']) {
  const afterUndo = typed ? 'with typing in the same save' : 'on its own'
  test(`split undo ${afterUndo} after a collaborator deletes a pasted paragraph`, async (t) => {
    const {mount, addWords, updateBody, expectText, writes, keys} = setup(t, [block('p1', 'Start text'), block('p2', 'Next line')])
    const editor = await mount()
    await editor.caret('Start text', 0)
    await editor.paste('x\n\ny\n\nz')
    await expectText(editor, ['x', 'y', 'zStart text', 'Next line'])
    await editor.draw()
    addWords(2)
    updateBody((body) => body.filter((_, i) => i !== 1))
    await editor.draw()
    await expectText(editor, ['x', 'zStart text one two three', 'Next line'])

    const before = writes()
    await editor.history()
    if (typed) {
      await editor.caret('Start text', 'Start text'.length)
      await editor.type(typed)
    }
    assert.equal(writes(), before, 'history and any typing are waiting for the same save')
    await expectText(editor, [`Start text${typed} one two three`, 'Next line'])
    assert.equal(writes(), before + 1)
    assert.deepEqual(keys(), ['p1', 'p2'])
    if (!typed) {
      await editor.history(true)
      await expectText(editor, ['x', 'zStart text one two three', 'Next line'])
      await editor.history()
      await expectText(editor, ['Start text one two three', 'Next line'])
    }
  })

  test(`split undo ${afterUndo} after a collaborator edits a moved inline object`, async (t) => {
    const chip = {_type: 'chip', _key: 'color-chip', label: 'Green', tone: 2}
    const updated = {_type: 'chip', _key: 'color-chip', label: 'Black'}
    const first = block('p1', 'Start text')
    const original = {...first, children: [...first.children, chip, {...first.children[0]!, _key: 'tail', text: ' and more'}]}
    const {mount, body, updateBody, writes, storedText} = setup(t, [original, block('p2', 'Next line')])
    const editor = await mount()
    const shownChip = () => editor.chip(chip._key)?.textContent?.replaceAll('\uFEFF', '')
    await editor.caret('Start text', 0)
    await editor.paste('x\n\ny\n\nz')
    await until(t, () => {
      assert.deepEqual(storedText(), ['x', 'y', 'zStart text and more', 'Next line'])
      assert.match(shownChip() ?? '', /zStart text.*Green.* and more/)
    })
    await editor.draw()
    updateBody((blocks) => blocks.map((b, i) => i !== 2 ? b : {
      ...b, children: (b.children as {_key: string}[]).map((child) => child._key === chip._key ? updated : child),
    }))
    await editor.draw()
    await until(t, () => assert.match(shownChip() ?? '', /zStart text.*Black.* and more/))

    const before = writes()
    await editor.history()
    if (typed) {
      await editor.caret('Start text', 'Start text'.length)
      await editor.type(typed)
    }
    assert.equal(writes(), before, 'history and any typing are waiting for the same save')
    await until(t, () => {
      assert.deepEqual(storedText(), [`Start text${typed} and more`, 'Next line'])
      assert.deepEqual((body()[0]!.children as {_key: string}[]).find((child) => child._key === chip._key), updated)
      assert.equal(shownChip(), `Start text${typed}Chip: Black and more`)
    })
    assert.equal(writes(), before + 1)
  })
}

for (const {name, edit, expected} of [
  {name: 'forward Delete', edit: (e: TestEditor) => e.deleteForward(), expected: ['Start textone two three', 'Next line']},
  {name: 'typing punctuation', edit: (e: TestEditor) => e.type('!'), expected: ['Start text! one two three', 'Next line']},
  {name: 'typing the same words as a collaborator', edit: (e: TestEditor) => e.type(' one two three'), expected: ['Start text one two three one two three', 'Next line']},
]) test(`split undo followed by ${name} works in one save`, async (t) => {
  for (const wait of [true, false]) {
    const {mount, addWords, expectText, writes} = setup(t, [block('p1', 'Start text'), block('p2', 'Next line')])
    const editor = await mount()
    await editor.caret('Start text', 0)
    await editor.paste('x\n\ny\n\nz')
    await expectText(editor, ['x', 'y', 'zStart text', 'Next line'])
    addWords(2)
    await editor.draw()
    await expectText(editor, ['x', 'y', 'zStart text one two three', 'Next line'])

    const before = writes()
    await editor.history()
    if (wait) await expectText(editor, ['Start text one two three', 'Next line'])
    assert.deepEqual(editor.shown(), ['Start text one two three', 'Next line'], 'undo has already restored the editor')
    await editor.caret('Start text', 'Start text'.length)
    await edit(editor)
    assert.equal(writes(), before + Number(wait), 'the edit has not saved yet')
    await expectText(editor, expected)
    assert.equal(writes(), before + Number(wait) + 1)
  }
})

test('split undo followed by a paste at the start of the restored text keeps the prefix before the paste', async (t) => {
  for (const wait of [true, false]) {
    const {mount, addWords, expectText, writes} = setup(t, [block('p1', 'Start text')])
    const editor = await mount()
    await editor.caret('Start text', 0)
    await editor.paste('x\n\ny\n\nz')
    await expectText(editor, ['x', 'y', 'zStart text'])
    addWords(0, {prefix: 'Fresh ', suffix: ''})
    await editor.draw()
    await expectText(editor, ['Fresh x', 'y', 'zStart text'])

    const before = writes()
    await editor.history()
    if (wait) await expectText(editor, ['Fresh Start text'])
    await editor.caret('Start text', 0)
    await editor.paste('First.\n\nNew.')
    assert.equal(writes(), before + Number(wait), 'the paste has not saved yet')
    await expectText(editor, ['Fresh First.', 'New.Start text'])
  }
})

test('split undo followed by rich paste keeps the recovered suffix bold and linked', async (t) => {
  const link = {_type: 'link', _key: 'suffix-link', href: 'https://example.com/suffix'}
  const marked = block('p1', 'Start text')
  const original = {...marked, markDefs: [link], children: [{...marked.children[0]!, marks: ['strong', link._key]}]}
  const formatting = (body: PtBlock[]) => body.map(({children, markDefs}) => ({
    spans: (children as {_key: string; text: string; marks: string[]}[]).map(({text, marks}) => ({text, marks})), markDefs,
  }))
  let waited: ReturnType<typeof formatting> | undefined
  for (const wait of [true, false]) {
    const {mount, addWords, expectText, writes, body} = setup(t, [original])
    const editor = await mount()
    await editor.caret('Start text', 0)
    await editor.paste('x\n\ny\n\nz')
    await expectText(editor, ['x', 'y', 'zStart text'])
    addWords(2)
    await editor.draw()
    await expectText(editor, ['x', 'y', 'zStart text one two three'])

    const before = writes()
    await editor.history()
    if (wait) await expectText(editor, ['Start text one two three'])
    await editor.caret('Start text', 0, 'Start text'.length)
    const pasted = [block('first', 'First.'), block('replacement', 'Replacement.')]
      .map((b) => ({...b, children: [{...b.children[0]!, marks: ['underline']}]}))
    await editor.paste(JSON.stringify(pasted), 'application/x-portable-text')
    assert.equal(writes(), before + Number(wait), 'the rich paste has not saved yet')
    await expectText(editor, ['First.', 'Replacement. one two three'])
    const actual = formatting(body())
    if (wait) {
      assert.deepEqual(actual, [{spans: [{text: 'First.', marks: ['underline']}], markDefs: []}, {spans: [
        {text: 'Replacement.', marks: ['underline']},
        {text: ' one two three', marks: ['strong', link._key]},
      ], markDefs: [link]}])
      waited = actual
    } else assert.deepEqual(actual, waited)
  }
})

for (const middle of ['', 'Middle text']) test(`split undo followed by a replacement across three paragraphs with ${middle ? 'a populated' : 'an empty'} middle`, async (t) => {
  for (const wait of [true, false]) {
    const {mount, addWords, expectText, writes} = setup(t, [block('p1', 'Start text'), block('p2', middle), block('p3', 'End text')])
    const editor = await mount()
    await editor.select('Start text', 5, 'End text', 4)
    await editor.paste('x\n\ny\n\nz')
    await expectText(editor, ['Startx', 'y', 'ztext'])
    addWords(0, {prefix: 'Fresh ', suffix: ''})
    addWords(2)
    await editor.draw()
    await expectText(editor, ['Fresh Startx', 'y', 'ztext one two three'])

    const before = writes()
    await editor.history()
    const restored = ['Fresh Start text', middle, 'End text one two three']
    if (wait) await expectText(editor, restored)
    assert.deepEqual(editor.shown(), restored, 'undo has already restored all three paragraphs')
    await editor.select('Start text', 0, 'End text', 'End text'.length)
    await editor.paste('First.\n\nSecond.')
    assert.equal(writes(), before + Number(wait), 'the replacement has not saved yet')
    await expectText(editor, ['Fresh First.', 'Second. one two three'])
  }
})

const pasteLines = 'x\n\ny\n\nz'

test('redo keeps a collaborator deletion of the restored split base', async (t) => {
  const {mount, updateBody, expectText, keys} = setup(t, [block('p1', 'Alpha Omega'), block('p2', 'Next line')])
  const editor = await mount()
  await editor.caret('Alpha Omega', 'Alpha '.length)
  await editor.paste(pasteLines)
  await expectText(editor, ['Alpha x', 'y', 'zOmega', 'Next line'])
  await editor.draw()

  await editor.history()
  const undone = ['Alpha Omega', 'Next line']
  await expectText(editor, undone)
  updateBody((body) => body.filter((b) => b._key !== 'p1'))
  editor.hear()
  assert.deepEqual(editor.shown(), undone, 'the deletion is still only in the cache')

  await editor.history(true)
  await expectText(editor, ['Next line'])
  await editor.history()
  await tick(t, 1100)
  await expectText(editor, ['Next line'])
  assert.deepEqual(keys(), ['p2'])
})

for (const movedAgain of [false, true]) test(
  `split history keeps an existing paragraph moved into a split gap${movedAgain ? ' and then moved out during undo' : ''}`,
  async (t) => {
    const {mount, updateBody, expectText, keys} = setup(t, [
      block('p0', 'Before line'), block('p1', 'Alpha Omega'), block('p2', 'Next line'),
    ])
    const editor = await mount()
    await editor.caret('Alpha Omega', 'Alpha '.length)
    await editor.paste(pasteLines)
    const pasted = ['Before line', 'Alpha x', 'y', 'zOmega', 'Next line']
    await expectText(editor, pasted)
    await editor.draw()

    updateBody(([before, head, middle, tail, next]) => [head!, middle!, before!, tail!, next!])
    editor.hear()
    assert.deepEqual(editor.shown(), pasted, 'the move is still only in the cache')
    const movedKeys = keys()

    await editor.history()
    const undone = ['Alpha Omega', 'Before line', 'Next line']
    await expectText(editor, undone)
    if (movedAgain) {
      updateBody(([base, before, next]) => [base!, next!, before!])
      editor.hear()
      assert.deepEqual(editor.shown(), undone)
    }
    await editor.history(true)
    await expectText(editor, movedAgain
      ? ['Alpha x', 'y', 'zOmega', 'Next line', 'Before line']
      : ['Alpha x', 'y', 'Before line', 'zOmega', 'Next line'])
    assert.deepEqual(keys(), movedAgain ? [...movedKeys.slice(0, 2), ...movedKeys.slice(3), 'p0'] : movedKeys)
    await editor.history()
    await expectText(editor, movedAgain ? ['Alpha Omega', 'Next line', 'Before line'] : undone)
    assert.deepEqual(keys(), movedAgain ? ['p1', 'p2', 'p0'] : ['p1', 'p0', 'p2'])
  },
)

for (const side of ['before', 'after'] as const) test(`redo keeps a recorded split gap when a neighbor is inserted ${side} it`, async (t) => {
  const {mount, updateBody, expectText, keys} = setup(t, [
    block('p0', 'Before line'), block('p1', 'Alpha Omega'), block('p2', 'Next line'),
  ])
  const editor = await mount()
  await editor.caret('Alpha Omega', 'Alpha '.length)
  await editor.paste(pasteLines)
  const pasted = ['Before line', 'Alpha x', 'y', 'zOmega', 'Next line']
  await expectText(editor, pasted)
  await editor.draw()
  const [beforeKey, headKey, middleKey, tailKey, nextKey] = keys()
  updateBody(([before, head, middle, tail, next]) => [head!, middle!, before!, tail!, next!])
  editor.hear()
  assert.deepEqual(editor.shown(), pasted, 'the move is still only in the cache')

  await editor.history()
  const undone = ['Alpha Omega', 'Before line', 'Next line']
  await expectText(editor, undone)
  const neighbor = block('neighbor', 'New neighbor')
  const at = side === 'before' ? 1 : 2
  updateBody((body) => [...body.slice(0, at), neighbor, ...body.slice(at)])
  editor.hear()
  assert.deepEqual(editor.shown(), undone, 'the insertion is still only in the cache')

  await editor.history(true)
  await expectText(editor, ['Alpha x', 'y', 'Before line', 'zOmega', 'New neighbor', 'Next line'])
  assert.deepEqual(keys(), [headKey, middleKey, beforeKey, tailKey, 'neighbor', nextKey])
  await editor.history()
  await expectText(editor, ['Alpha Omega', 'Before line', 'New neighbor', 'Next line'])
})

function checkHistorySave(t: TestContext, shown: () => string[], storedText: () => string[]) {
  return async (expected: string[]) => {
    await tick(t, 1100)
    assert.deepEqual(storedText(), expected, 'stored text')
    assert.deepEqual(shown(), expected, 'text in the editor that pasted')
  }
}

test('redo keeps two gap paragraphs moved to the end when either pair could have moved', async (t) => {
  const {mount, updateBody, expectText, keys} = setup(t, [
    block('before', 'Before line'), block('p1', 'Alpha Omega'), block('other', 'Other line'),
    block('next', 'Next line'), block('last', 'Last line'),
  ])
  const editor = await mount()
  await editor.caret('Alpha Omega', 'Alpha '.length)
  await editor.paste(pasteLines)
  await expectText(editor, ['Before line', 'Alpha x', 'y', 'zOmega', 'Other line', 'Next line', 'Last line'])
  await editor.draw()
  const [beforeKey, headKey, middleKey, tailKey, otherKey, nextKey, lastKey] = keys()
  updateBody(([before, head, middle, tail, other, ...rest]) => [head!, before!, middle!, other!, tail!, ...rest])
  editor.hear()

  await editor.history()
  const undone = ['Alpha Omega', 'Before line', 'Other line', 'Next line', 'Last line']
  await expectText(editor, undone)
  updateBody(([base, before, other, next, last]) => [base!, next!, last!, before!, other!])
  editor.hear()
  assert.deepEqual(editor.shown(), undone, 'the move is still only in the cache')

  await editor.history(true)
  await expectText(editor, ['Alpha x', 'y', 'zOmega', 'Next line', 'Last line', 'Before line', 'Other line'])
  assert.deepEqual(keys(), [headKey, middleKey, tailKey, nextKey, lastKey, beforeKey, otherKey])
})

for (const [position, at] of [['next to the base', 1], ['between gap paragraphs', 2]] as const) test(
  `split history keeps both gaps when the last paragraph moves ${position} during undo`,
  async (t) => {
    const {mount, updateBody, storedText, keys} = setup(t, [
      block('before', 'Before line'), block('p1', 'Alpha Omega'), block('other', 'Other line'),
      block('next', 'Next line'), block('last', 'Last line'),
    ])
    const editor = await mount()
    await editor.caret('Alpha Omega', 'Alpha '.length)
    const expectSaved = checkHistorySave(t, editor.shown, storedText)
    await editor.paste(pasteLines)
    const pasted = ['Before line', 'Alpha x', 'y', 'zOmega', 'Other line', 'Next line', 'Last line']
    await expectSaved(pasted)
    await editor.draw()
    const [beforeKey, headKey, middleKey, tailKey, otherKey, nextKey, lastKey] = keys()
    updateBody(([before, head, middle, tail, other, ...rest]) => [head!, before!, middle!, other!, tail!, ...rest])
    editor.hear()
    assert.deepEqual(editor.shown(), pasted)

    await editor.history()
    const undone = ['Alpha Omega', 'Before line', 'Other line', 'Next line', 'Last line']
    await expectSaved(undone)
    updateBody((body) => [...body.slice(0, at), body.at(-1)!, ...body.slice(at, -1)])
    editor.hear()
    assert.deepEqual(editor.shown(), undone, 'the move is still only in the cache')

    for (let cycle = 0; cycle < 2; cycle++) {
      await editor.history(true)
      await expectSaved(['Alpha x', 'Before line', 'y', 'Other line', 'zOmega', 'Last line', 'Next line'])
      assert.deepEqual(keys(), [headKey, beforeKey, middleKey, otherKey, tailKey, lastKey, nextKey])
      await editor.history()
      await expectSaved(['Alpha Omega', 'Before line', 'Other line', 'Last line', 'Next line'])
      assert.deepEqual(keys(), [headKey, beforeKey, otherKey, lastKey, nextKey])
    }
  },
)

test(
  'split history keeps both gaps when a preceding paragraph moves next to the base during undo',
  async (t) => {
    const {mount, updateBody, storedText, keys} = setup(t, [
      block('first', 'First line'), block('p1', 'Alpha Omega'),
    ])
    const editor = await mount()
    await editor.caret('Alpha Omega', 0)
    const expectSaved = checkHistorySave(t, editor.shown, storedText)
    await editor.paste(pasteLines)
    const pasted = ['First line', 'x', 'y', 'zAlpha Omega']
    await expectSaved(pasted)
    await editor.draw()
    const [firstKey, headKey, middleKey, tailKey] = keys()
    updateBody(([first, head, middle, tail]) => [
      first!, head!, block('before', 'Before line'), middle!, block('other', 'Other line'), tail!,
    ])
    editor.hear()
    assert.deepEqual(editor.shown(), pasted)

    await editor.history()
    const undone = ['First line', 'Before line', 'Other line', 'Alpha Omega']
    await expectSaved(undone)
    updateBody(([first, before, other, base]) => [before!, other!, first!, base!])
    editor.hear()
    assert.deepEqual(editor.shown(), undone, 'the move is still only in the cache')

    for (let cycle = 0; cycle < 2; cycle++) {
      await editor.history(true)
      await expectSaved(['First line', 'x', 'Before line', 'y', 'Other line', 'zAlpha Omega'])
      assert.deepEqual(keys(), [firstKey, headKey, 'before', middleKey, 'other', tailKey])
      await editor.history()
      await expectSaved(undone)
      assert.deepEqual(keys(), [firstKey, 'before', 'other', headKey])
    }
  },
)

for (const [original, prefix, suffix, deleted, unsplit] of [
  ['Start text', 'x', 'zStart text', 2, ['', 'Next line']],
  ['Alpha Omega', 'Alpha x', 'zOmega', 2, ['Alpha ', 'Next line']],
  ['Alpha Omega', 'Alpha x', 'zOmega', 0, ['Omega', 'Next line']],
] as const) test(`undo and redo keep original text from a deleted split ${deleted ? 'tail' : 'prefix'} out (${original})`, async (t) => {
  const {mount, updateBody, expectText} = setup(t, [block('p1', original), block('p2', 'Next line')])
  const editor = await mount()
  await editor.caret(original, prefix.length - 1)
  await editor.paste(pasteLines)
  const pasted = [prefix, 'y', suffix, 'Next line']
  await expectText(editor, pasted)
  await editor.draw()
  updateBody((body) => body.filter((_, i) => i !== deleted))
  await editor.draw()
  const split = pasted.filter((_, i) => i !== deleted)
  await expectText(editor, split)

  await editor.history()
  await expectText(editor, [...unsplit])
  await editor.history(true)
  await expectText(editor, split)
  await editor.history()
  await expectText(editor, [...unsplit])
})

test('undo and redo keep the original text once after a collaborator joins two split blocks', async (t) => {
  const {mount, expectText} = setup(t, [block('p1', 'Alpha Omega'), block('p2', 'Next line')])
  const editor = await mount()
  const collaborator = await mount()
  await editor.caret('Alpha Omega', 'Alpha '.length)
  await editor.paste(pasteLines)
  const pasted = ['Alpha x', 'y', 'zOmega', 'Next line']
  await expectText(editor, pasted)
  await editor.draw()
  await collaborator.draw()
  await expectText(collaborator, pasted)

  await collaborator.caret('y', 1)
  await collaborator.deleteForward()
  const joined = ['Alpha x', 'yzOmega', 'Next line']
  await expectText(collaborator, joined)
  await editor.caret('Next line', 0)
  await editor.draw()
  await expectText(editor, joined)

  const unsplit = ['Alpha Omega', 'Next line']
  await editor.history()
  await expectText(editor, unsplit)
  await editor.history(true)
  await expectText(editor, joined)
  await editor.history()
  await expectText(editor, unsplit)
})

test('redo and the next undo respect a collaborator paragraph moved while the paste was undone', async (t) => {
  const {mount, updateBody, expectText, keys} = setup(t, [block('p1', 'Start text'), block('p2', 'Next line')])
  const editor = await mount()
  const separate = block('separate', 'Separate paragraph.')
  await editor.caret('Start text', 0)
  await editor.paste(pasteLines)
  await expectText(editor, ['x', 'y', 'zStart text', 'Next line'])
  await editor.draw()
  updateBody((body) => [...body.slice(0, 2), separate, ...body.slice(2)])
  await editor.draw()
  await expectText(editor, ['x', 'y', 'Separate paragraph.', 'zStart text', 'Next line'])

  await editor.history()
  await expectText(editor, ['Separate paragraph.', 'Start text', 'Next line'])
  updateBody((body) => [...body.filter((b) => b._key !== 'separate'), body.find((b) => b._key === 'separate')!])
  editor.hear()
  assert.deepEqual(editor.shown(), ['Separate paragraph.', 'Start text', 'Next line'], 'the move is still only in the cache')
  await editor.history(true)
  await expectText(editor, ['x', 'y', 'zStart text', 'Next line', 'Separate paragraph.'])
  await editor.history()
  await expectText(editor, ['Start text', 'Next line', 'Separate paragraph.'])
  assert.deepEqual(keys(), ['p1', 'p2', 'separate'])
})

test('split history keeps one Omega after a cache-only join of the head and middle', async (t) => {
  const {mount, expectText, keys} = setup(t, [block('p1', 'Alpha Omega'), block('p2', 'Next line')])
  const editor = await mount()
  const collaborator = await mount()
  await editor.caret('Alpha Omega', 'Alpha '.length)
  await editor.paste(pasteLines)
  const pasted = ['Alpha x', 'y', 'zOmega', 'Next line']
  await expectText(editor, pasted)
  await editor.draw()
  await collaborator.draw()
  await expectText(collaborator, pasted)

  await collaborator.caret('Alpha x', 'Alpha x'.length)
  await collaborator.deleteForward()
  const joined = ['Alpha xy', 'zOmega', 'Next line']
  await expectText(collaborator, joined)
  const joinedKeys = keys()
  await editor.caret('Next line', 0)
  editor.hear()
  assert.deepEqual(editor.shown(), pasted)

  const undone = ['Alpha Omega', 'Next line']
  await editor.history()
  await expectText(editor, undone)
  assert.deepEqual(keys(), ['p1', 'p2'])
  await editor.history(true)
  await expectText(editor, joined)
  assert.deepEqual(keys(), joinedKeys)
  await editor.history()
  await expectText(editor, undone)
  assert.deepEqual(keys(), ['p1', 'p2'])
})

test('split history keeps the tail paragraph empty after a collaborator clears it', async (t) => {
  const {mount, expectText, keys} = setup(t, [block('p1', 'Alpha Omega'), block('p2', 'Next line')])
  const editor = await mount()
  const collaborator = await mount()
  await editor.caret('Alpha Omega', 'Alpha '.length)
  await editor.paste(pasteLines)
  const pasted = ['Alpha x', 'y', 'zOmega', 'Next line']
  await expectText(editor, pasted)
  const splitKeys = keys()
  await editor.draw()
  await collaborator.draw()
  await expectText(collaborator, pasted)

  await collaborator.caret('zOmega', 0, 'zOmega'.length)
  await collaborator.deleteForward()
  const cleared = ['Alpha x', 'y', '', 'Next line']
  await expectText(collaborator, cleared)
  assert.deepEqual(keys(), splitKeys)
  await editor.caret('Next line', 0)
  editor.hear()
  assert.deepEqual(editor.shown(), pasted)

  const undone = ['Alpha ', 'Next line']
  await editor.history()
  await expectText(editor, undone)
  await editor.history(true)
  await expectText(editor, cleared)
  assert.deepEqual(keys(), splitKeys)
  await editor.history()
  await expectText(editor, undone)
})

for (const addNeighbor of [false, true]) test(`split history preserves a cache-only swap of two gap paragraphs${addNeighbor ? ' with a new neighbor between them' : ''}`, async (t) => {
  const {mount, updateBody, expectText, keys} = setup(t, [block('p1', 'Start text'), block('p2', 'Next line')])
  const editor = await mount()
  await editor.caret('Start text', 0)
  await editor.paste(pasteLines)
  await expectText(editor, ['x', 'y', 'zStart text', 'Next line'])
  await editor.draw()
  const first = block('first-added', 'First added.')
  const second = block('second-added', 'Second added.')
  updateBody(([head, middle, tail, next]) => [head!, first, middle!, second, tail!, next!])
  await editor.draw()
  await expectText(editor, ['x', 'First added.', 'y', 'Second added.', 'zStart text', 'Next line'])

  await editor.history()
  const undone = ['First added.', 'Second added.', 'Start text', 'Next line']
  await expectText(editor, undone)
  const neighbor = block('neighbor', 'New neighbor')
  updateBody(([a, b, ...body]) => addNeighbor ? [b!, neighbor, a!, ...body] : [b!, a!, ...body])
  editor.hear()
  assert.deepEqual(editor.shown(), undone)
  const leadingText = addNeighbor ? ['New neighbor'] : []
  await editor.history(true)
  await expectText(editor, [...leadingText, 'x', 'Second added.', 'y', 'First added.', 'zStart text', 'Next line'])
  await editor.history()
  await expectText(editor, [...leadingText, 'Second added.', 'First added.', 'Start text', 'Next line'])
  assert.deepEqual(keys(), [...(addNeighbor ? ['neighbor'] : []), 'second-added', 'first-added', 'p1', 'p2'])
})

test('split history preserves a cache-only swap of outer paragraphs', async (t) => {
  const {mount, updateBody, expectText, keys} = setup(t, [
    block('p0', 'Before line'), block('p1', 'Alpha Omega'), block('p2', 'Next line'), block('p3', 'Final line'),
  ])
  const editor = await mount()
  await editor.caret('Alpha Omega', 'Alpha '.length)
  await editor.paste(pasteLines)
  await expectText(editor, ['Before line', 'Alpha x', 'y', 'zOmega', 'Next line', 'Final line'])
  await editor.draw()
  await editor.history()
  const undone = ['Before line', 'Alpha Omega', 'Next line', 'Final line']
  await expectText(editor, undone)
  updateBody(([before, ...rest]) => [rest.at(-1)!, ...rest.slice(0, -1), before!])
  editor.hear()
  assert.deepEqual(editor.shown(), undone)
  await editor.history(true)
  await expectText(editor, ['Final line', 'Alpha x', 'y', 'zOmega', 'Next line', 'Before line'])
  await editor.history()
  await expectText(editor, ['Final line', 'Alpha Omega', 'Next line', 'Before line'])
  assert.deepEqual(keys(), ['p3', 'p1', 'p2', 'p0'])
})

for (const typed of ['', '!']) {
  const mode = typed ? 'with typing before save' : 'without another edit'
  for (const deleted of [1, 2]) test(`undo after the first ${deleted} pasted block(s) are deleted in a one-paragraph field ${mode}`, async (t) => {
    const {mount, addWords, updateBody, expectText, keys, writes} = setup(t, [block('p1', 'Start text')])
    const editor = await mount()
    await editor.caret('Start text', 0)
    await editor.paste(pasteLines)
    await expectText(editor, ['x', 'y', 'zStart text'])
    await editor.draw()
    addWords(2)
    updateBody((body) => body.slice(deleted))
    await editor.draw()
    await expectText(editor, [...(deleted === 1 ? ['y'] : []), 'zStart text one two three'])

    const before = writes()
    await editor.history()
    assert.deepEqual(editor.shown(), ['Start text one two three'], 'undo immediately restores the paragraph')
    if (typed) {
      await editor.caret('Start text', 'Start text'.length)
      await editor.type(typed)
    }
    assert.equal(writes(), before, 'the undo and any typing have yet to save')
    await expectText(editor, [`Start text${typed} one two three`])
    assert.deepEqual(keys(), ['p1'])
  })

  for (const deleted of [0, 2]) test(`redo and undo after the ${deleted === 0 ? 'first' : 'last'} pasted block is deleted ${mode}`, async (t) => {
    const {mount, addWords, updateBody, expectText, keys, writes} = setup(t, [block('p1', 'Start text'), block('p2', 'Next line')])
    const editor = await mount()
    await editor.caret('Start text', 0)
    await editor.paste(pasteLines)
    await expectText(editor, ['x', 'y', 'zStart text', 'Next line'])
    await editor.draw()
    if (deleted === 0) addWords(2)
    updateBody((body) => body.filter((_, i) => i !== deleted))
    await editor.draw()
    const split = deleted === 0 ? ['y', 'zStart text one two three', 'Next line'] : ['x', 'y', 'Next line']
    await expectText(editor, split)
    const splitKeys = keys()
    await editor.history()
    const undone = [deleted === 0 ? 'Start text one two three' : '', 'Next line']
    await expectText(editor, undone)

    const before = writes()
    await editor.history(true)
    assert.deepEqual(editor.shown(), split, 'redo restores the split with its surviving blocks')
    if (typed) {
      await editor.caret('Next line', 'Next line'.length)
      await editor.type(typed)
    }
    assert.equal(writes(), before, 'the redo and any typing have yet to save')
    await expectText(editor, [...split.slice(0, -1), `Next line${typed}`])
    assert.deepEqual(keys(), splitKeys)
    if (!typed) {
      await editor.history()
      await expectText(editor, undone)
    }
  })

  for (const replacement of ['New collaborator paragraph.', 'y']) test(`undo and redo keep a fresh-key ${replacement === 'y' ? 'same-text' : 'replacement'} paragraph ${mode}`, async (t) => {
    const {mount, addWords, updateBody, expectText, keys, writes} = setup(t, [block('p1', 'Start text'), block('p2', 'Next line')])
    const editor = await mount()
    await editor.caret('Start text', 0)
    await editor.paste(pasteLines)
    await expectText(editor, ['x', 'y', 'zStart text', 'Next line'])
    await editor.draw()
    addWords(2)
    updateBody((body) => body.map((b, i) => i === 1 ? block('replacement', replacement) : b))
    await editor.draw()
    const split = ['x', replacement, 'zStart text one two three', 'Next line']
    await expectText(editor, split)
    const splitKeys = keys()

    const before = writes()
    await editor.history()
    assert.deepEqual(editor.shown(), [replacement, 'Start text one two three', 'Next line'])
    if (typed) {
      await editor.caret('Start text', 'Start text'.length)
      await editor.type(typed)
    }
    assert.equal(writes(), before, 'the undo and any typing have yet to save')
    await expectText(editor, [replacement, `Start text${typed} one two three`, 'Next line'])
    assert.deepEqual(keys(), ['replacement', 'p1', 'p2'])
    if (!typed) {
      await editor.history(true)
      await expectText(editor, split)
      assert.deepEqual(keys(), splitKeys)
    }
  })

  test(`undo and redo keep a collaborator’s inline object deletion ${mode}`, async (t) => {
    const chip = {_type: 'chip', _key: 'color-chip', label: 'Green', tone: 2}
    const first = block('p1', 'Start text')
    const original = {...first, children: [...first.children, chip]}
    const {mount, body, updateBody, storedText, expectText, writes} = setup(t, [original, block('p2', 'Next line')])
    const editor = await mount()
    const assertNoChip = () => {
      assert.ok(!editor.chip(chip._key), 'chip on screen')
      assert.ok(body().every((b) => (b.children as {_key: string}[]).every((c) => c._key !== chip._key)), 'chip in storage')
    }
    await editor.caret('Start text', 0)
    await editor.paste(pasteLines)
    await until(t, () => {
      assert.deepEqual(storedText(), ['x', 'y', 'zStart text', 'Next line'])
      assert.match(editor.chip(chip._key)?.textContent ?? '', /zStart text.*Green/)
    })
    await editor.draw()
    updateBody((value) => value.map((b, i) => i === 2 ? {
      ...b, children: (b.children as {_key: string}[]).filter((child) => child._key !== chip._key),
    } : b))
    await editor.draw()
    await expectText(editor, ['x', 'y', 'zStart text', 'Next line'])
    assertNoChip()

    const before = writes()
    await editor.history()
    assert.ok(!editor.chip(chip._key), 'undo immediately keeps the chip deleted')
    if (typed) {
      await editor.caret('Start text', 'Start text'.length)
      await editor.type(typed)
    }
    assert.equal(writes(), before, 'the undo and any typing have yet to save')
    await expectText(editor, [`Start text${typed}`, 'Next line'])
    assertNoChip()
    if (!typed) {
      await editor.history(true)
      await expectText(editor, ['x', 'y', 'zStart text', 'Next line'])
      assertNoChip()
    }
  })

  test(`undo and redo keep a collaborator’s link destination ${mode}`, async (t) => {
    const link = {_type: 'link', _key: 'color-link', href: 'https://example.com/green'}
    const edited = {...link, href: 'https://example.com/black'}
    const first = block('p1', 'Start text')
    const original = {...first, markDefs: [link], children: [{...first.children[0]!, marks: [link._key]}]}
    const {mount, body, updateBody, expectText, writes} = setup(t, [original, block('p2', 'Next line')])
    const editor = await mount()
    const assertLink = (i: number) => {
      assert.deepEqual(body()[i]!.markDefs, [edited])
      assert.ok((body()[i]!.children as {text: string; marks: string[]}[]).some((c) => c.text.includes('Start text') && c.marks.includes(link._key)))
    }
    await editor.caret('Start text', 0)
    await editor.paste(pasteLines)
    await expectText(editor, ['x', 'y', 'zStart text', 'Next line'])
    await editor.draw()
    updateBody((value) => value.map((b, i) => i === 2 ? {...b, markDefs: [edited]} : b))
    await editor.draw()
    assertLink(2)

    const before = writes()
    await editor.history()
    if (typed) {
      await editor.caret('Start text', 'Start text'.length)
      await editor.type(typed)
    }
    assert.equal(writes(), before, 'the undo and any typing have yet to save')
    await expectText(editor, [`Start text${typed}`, 'Next line'])
    assertLink(0)
    if (!typed) {
      await editor.history(true)
      await expectText(editor, ['x', 'y', 'zStart text', 'Next line'])
      assertLink(2)
    }
  })
}

for (const typed of ['', '!']) {
  const mode = typed ? 'with typing before save' : 'without another edit'

  test(`redo survives an empty native undo in a one-paragraph field ${mode}`, async (t) => {
    const {mount, addWords, updateBody, expectText, keys, writes} = setup(t, [block('p1', 'Start text')])
    const editor = await mount()
    await editor.caret('Start text', 0)
    await editor.paste(pasteLines)
    await expectText(editor, ['x', 'y', 'zStart text'])
    await editor.draw()
    addWords(2)
    updateBody((body) => body.slice(2))
    await editor.draw()
    const split = ['zStart text one two three']
    await expectText(editor, split)
    const splitKeys = keys()

    await editor.history()
    await expectText(editor, ['Start text one two three'])
    assert.deepEqual(keys(), ['p1'])
    await editor.history(true)
    assert.deepEqual(editor.shown(), split, 'redo immediately restores the surviving split block')
    await expectText(editor, split)
    assert.deepEqual(keys(), splitKeys)

    const before = writes()
    await editor.history()
    if (typed) {
      await editor.caret('Start text', 'Start text'.length)
      await editor.type(typed)
    }
    assert.equal(writes(), before)
    await expectText(editor, [`Start text${typed} one two three`])
    assert.deepEqual(keys(), ['p1'])
  })

  for (const removeDefinition of [true, false]) test(`undo and redo keep a moved link's ${removeDefinition ? 'definition and mark' : 'mark'} deleted ${mode}`, async (t) => {
    const link = {_type: 'link', _key: 'color-link', href: 'https://example.com/green'}
    const first = block('p1', 'Start text')
    const original = {...first, markDefs: [link], children: [{...first.children[0]!, marks: [link._key]}]}
    const {mount, body, updateBody, expectText, writes} = setup(t, [original, block('p2', 'Next line')])
    const editor = await mount()
    const split = ['x', 'y', 'zStart text', 'Next line']
    const undone = ['Start text', 'Next line']
    await editor.caret('Start text', 0)
    await editor.paste(pasteLines)
    await expectText(editor, split)
    await editor.draw()
    const tail = body()[2]!
    assert.deepEqual(tail.markDefs, [link])
    updateBody((blocks) => blocks.map((b) => b === tail ? {
      ...b,
      markDefs: removeDefinition ? [] : b.markDefs,
      children: (b.children as {marks: string[]}[]).map((child) => ({...child, marks: child.marks.filter((mark) => mark !== link._key)})),
    } : b))
    await editor.draw()

    const assertNoLink = () => {
      for (const b of body()) {
        if (removeDefinition) assert.deepEqual(b.markDefs, [])
        assert.ok((b.children as {marks: string[]}[]).every((child) => !child.marks.includes(link._key)), 'the deleted link mark stays absent')
      }
    }
    await editor.history()
    await expectText(editor, undone)
    assertNoLink()
    await editor.history(true)
    await expectText(editor, split)
    assertNoLink()

    const before = writes()
    await editor.history()
    if (typed) {
      await editor.caret('Next line', 'Next line'.length)
      await editor.type(typed)
    }
    assert.equal(writes(), before)
    await expectText(editor, ['Start text', `Next line${typed}`])
    assertNoLink()
  })

  test(`undo and redo honor complete split deletion seen only by the document cache ${mode}`, async (t) => {
    const {mount, updateBody, expectText, keys, writes} = setup(t, [block('p0', 'Before'), block('p1', 'Start text'), block('p2', 'After')])
    const editor = await mount()
    await editor.caret('Start text', 0)
    await editor.paste(pasteLines)
    const split = ['Before', 'x', 'y', 'zStart text', 'After']
    await expectText(editor, split)
    await editor.draw()
    const remote = ['Edited Before', 'Edited After']
    updateBody(() => [block('p0', remote[0]!), block('p2', remote[1]!)])
    editor.hear()
    assert.deepEqual(editor.shown(), split, 'the editor has not rendered the cached deletions')

    const before = writes()
    await editor.history()
    assert.deepEqual(editor.shown(), remote, 'undo immediately respects the cached deletions')
    if (typed) {
      await editor.caret('Edited After', 'Edited After'.length)
      await editor.type(typed)
    }
    assert.equal(writes(), before)
    const expected = ['Edited Before', `Edited After${typed}`]
    await expectText(editor, expected)
    assert.deepEqual(keys(), ['p0', 'p2'])
    if (typed) {
      // Undo the keystroke. The keystroke became the redo step.
      await editor.history()
      await expectText(editor, remote)
    }
    await editor.history(true)
    await tick(t, 1100)
    await expectText(editor, typed ? expected : remote)
    await editor.history()
    await tick(t, 1100)
    await expectText(editor, remote)
    assert.deepEqual(keys(), ['p0', 'p2'])
  })

  test(`redo keeps a fresh-key paragraph inserted inside the split ${mode}`, async (t) => {
    const {mount, updateBody, expectText, keys, writes} = setup(t, [block('p1', 'Start text'), block('p2', 'Next line')])
    const editor = await mount()
    await editor.caret('Start text', 0)
    await editor.paste(pasteLines)
    await expectText(editor, ['x', 'y', 'zStart text', 'Next line'])
    await editor.draw()
    updateBody((body) => [...body.slice(0, 2), block('separate', 'Separate paragraph.'), ...body.slice(2)])
    await editor.draw()
    const split = ['x', 'y', 'Separate paragraph.', 'zStart text', 'Next line']
    await expectText(editor, split)
    const splitKeys = keys()

    await editor.history()
    await expectText(editor, ['Separate paragraph.', 'Start text', 'Next line'])
    const undoKeys = keys()
    await editor.history(true)
    assert.deepEqual(editor.shown(), split, 'redo restores the split without duplicating text')
    assert.deepEqual(undoKeys, ['separate', 'p1', 'p2'])
    await expectText(editor, split)
    assert.deepEqual(keys(), splitKeys)

    const before = writes()
    await editor.history()
    if (typed) {
      await editor.caret('Start text', 'Start text'.length)
      await editor.type(typed)
    }
    assert.equal(writes(), before)
    await expectText(editor, ['Separate paragraph.', `Start text${typed}`, 'Next line'])
    assert.deepEqual(keys(), ['separate', 'p1', 'p2'])
  })
}
