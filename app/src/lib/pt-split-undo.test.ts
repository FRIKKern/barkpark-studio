import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {PtBlock} from './pt-value.ts'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/'})
const globals = globalThis as Record<string, unknown>
const browser = win as unknown as Record<string, unknown>
const apple = /Mac|iPod|iPhone|iPad/.test(win.navigator.userAgent)

for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = browser[name]
}
for (const [name, value] of Object.entries({window: win, document: win.document, getSelection: win.getSelection, requestAnimationFrame: win.requestAnimationFrame, cancelAnimationFrame: win.cancelAnimationFrame, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
// The plain text paste converter also looks for Word and Google Docs markup.
;(Object.getPrototypeOf(new win.DOMParser().parseFromString('<p></p>', 'text/html')) as {evaluate: unknown}).evaluate = () => ({iterateNext: () => null})
after(() => win.happyDOM.close())

const {default: PortableTextInput} = await import('../components/PortableTextInput.tsx')
const {DocIdContext} = await import('../components/doc-ids.ts')
const {EditPathContext} = await import('../components/Fields.tsx')
const {schemasQuery} = await import('./data.ts')
const {getPath, setPath} = await import('./paths.ts')
const {createRoot} = await import('react-dom/client')

const ID = 'undo-split-paste'
const field = {name: 'body', type: 'richText', format: 'portableText'} as const
const block = (key: string, text: string) => ({_type: 'block', _key: key, style: 'normal', markDefs: [], children: [{_type: 'span', _key: `${key}s`, text, marks: []}]})
const texts = (body: PtBlock[]) => body.map((b) => (b.children as {text: string}[]).map((c) => c.text).join(''))
const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(check: () => void) {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    try {
      return check()
    } catch {
      await act(async () => { await tick(20) })
    }
  }
  check()
}

const initial = [block('p0', 'Kettle on.'), block('p1', 'Start text'), block('p2', 'Cups out.')]

function setup(t: TestContext, body = initial) {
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
    await until(() => assert.ok(box.querySelector('.pt-input[data-ready]')))
    const editable = () => box.querySelector<InstanceType<typeof win.HTMLElement>>('[contenteditable="true"]')!
    const select = (text: string, offset: number, endText: string, end: number) => act(async () => {
      const el = editable()
      el.focus()
      const node = (text: string) => [...el.querySelectorAll('*')].find((e) => e.childElementCount === 0 && e.textContent === text)!.firstChild!
      win.getSelection()!.setBaseAndExtent(node(text), offset, node(endText), end)
      win.document.dispatchEvent(new win.Event('selectionchange'))
      await tick(50)
    })
    const caret = (text: string, offset: number, end = offset) => select(text, offset, text, end)
    const paste = (text: string) => act(async () => {
      const data = new win.DataTransfer()
      data.setData('text/plain', text)
      editable().dispatchEvent(new win.ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}))
    })
    const history = (redo = false) => act(async () => {
      editable().dispatchEvent(new win.KeyboardEvent('keydown', {key: 'z', code: 'KeyZ', ctrlKey: !apple, metaKey: apple, shiftKey: redo, bubbles: true, cancelable: true}))
    })
    const shown = () => [...(editable()?.children ?? [])].map((el) => el.textContent)
    return {draw, hear, select, caret, paste, history, shown}
  }
  const addWords = (index: number, {prefix = '', suffix = ' one two three'} = {}) => {
    const item = stored.body[index]!
    const span = (item.children as {_key: string; text: string}[]).at(-1)!
    const path = `body[_key=="${item._key}"].children[_key=="${span._key}"].text`
    stored = setPath(stored, path, prefix + span.text + suffix)
  }
  const storedText = () => texts(stored.body)
  const expectText = (editor: Awaited<ReturnType<typeof mount>>, want: string[]) => until(() => {
    assert.deepEqual(storedText(), want, 'stored text')
    assert.deepEqual(editor.shown(), want, 'text in the editor that pasted')
  })
  return {mount, addWords, storedText, expectText, writes: () => writes, keys: () => stored.body.map((block) => block._key)}
}

for (const order of ['split first', 'words first']) test(`undo a split paste with another editor’s words (${order})`, async (t) => {
  const {mount, storedText, expectText} = setup(t)
  const a = await mount()
  const b = await mount()

  if (order === 'split first') {
    await b.caret('Start text', 0)
    await b.paste('x\n\ny\n\nz ')
    await until(() => assert.deepEqual(storedText(), ['Kettle on.', 'x', 'y', 'zStart text', 'Cups out.']))
    await b.draw()
    await a.draw()
    await until(() => assert.deepEqual(a.shown(), ['Kettle on.', 'x', 'y', 'zStart text', 'Cups out.']))
    await a.caret('zStart text', 'zStart text'.length)
    await a.paste(' one two three')
    await until(() => assert.deepEqual(storedText(), ['Kettle on.', 'x', 'y', 'zStart textone two three', 'Cups out.']))
    await b.caret('zStart text', 'zStart text'.length)
    await b.draw()
  } else {
    await a.caret('Start text', 'Start text'.length)
    await a.paste(' one two three')
    await until(() => assert.deepEqual(storedText(), ['Kettle on.', 'Start textone two three', 'Cups out.']))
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
  await act(async () => { await tick(100) })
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
    if (i > 0) await act(async () => { await tick(100) })
    await editor.history(i % 2 === 1)
  }
  assert.equal(writes(), before, 'all history actions are waiting for the same save')
  await act(async () => { await tick(1100) })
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
  await act(async () => { await tick(100) })
  await editor.history(true)
  await act(async () => { await tick(100) })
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
  await act(async () => { await tick(100) })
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

test('a replacement can remove a restored paragraph before undo saves', async (t) => {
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
  await editor.select('Start text', 0, 'Cups out.', 'Cups out.'.length)
  await editor.paste('Replacement.')
  assert.equal(writes(), before, 'both edits are waiting for the same save')
  await expectText(editor, ['Kettle on.', 'Replacement. one two three'])
  assert.equal(writes(), before + 1)
  assert.deepEqual(keys(), ['p0', 'p1'])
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
