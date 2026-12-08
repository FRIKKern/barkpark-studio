import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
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

for (const order of ['split first', 'words first']) test(`undo a split paste with another editor’s words (${order})`, async (t) => {
  const initial = [block('p0', 'Kettle on.'), block('p1', 'Start text'), block('p2', 'Cups out.')]
  let stored: {body: PtBlock[]} = {body: initial}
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
    const caret = (text: string, offset: number) => act(async () => {
      const el = editable()
      el.focus()
      const node = [...el.querySelectorAll('*')].find((e) => e.childElementCount === 0 && e.textContent === text)!.firstChild!
      win.getSelection()!.collapse(node, offset)
      win.document.dispatchEvent(new win.Event('selectionchange'))
      await tick(50)
    })
    const paste = (text: string) => act(async () => {
      const data = new win.DataTransfer()
      data.setData('text/plain', text)
      editable().dispatchEvent(new win.ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}))
    })
    const history = (redo = false) => act(async () => {
      editable().dispatchEvent(new win.KeyboardEvent('keydown', {key: 'z', code: 'KeyZ', ctrlKey: !apple, metaKey: apple, shiftKey: redo, bubbles: true, cancelable: true}))
    })
    const shown = () => [...(editable()?.children ?? [])].map((el) => el.textContent)
    return {draw, hear, caret, paste, history, shown}
  }
  const a = await mount()
  const b = await mount()

  if (order === 'split first') {
    await b.caret('Start text', 0)
    await b.paste('x\n\ny\n\nz ')
    await until(() => assert.deepEqual(texts(stored.body), ['Kettle on.', 'x', 'y', 'zStart text', 'Cups out.']))
    await b.draw()
    await a.draw()
    await until(() => assert.deepEqual(a.shown(), ['Kettle on.', 'x', 'y', 'zStart text', 'Cups out.']))
    await a.caret('zStart text', 'zStart text'.length)
    await a.paste(' one two three')
    await until(() => assert.deepEqual(texts(stored.body), ['Kettle on.', 'x', 'y', 'zStart textone two three', 'Cups out.']))
    await b.caret('zStart text', 'zStart text'.length)
    await b.draw()
  } else {
    await a.caret('Start text', 'Start text'.length)
    await a.paste(' one two three')
    await until(() => assert.deepEqual(texts(stored.body), ['Kettle on.', 'Start textone two three', 'Cups out.']))
    await b.caret('Start text', 0)
    b.hear() // The save can see A's words before B's editor draws them.
    await b.paste('x\n\ny\n\nz ')
  }
  const split = ['Kettle on.', 'x', 'y', 'zStart textone two three', 'Cups out.']
  const undone = ['Kettle on.', 'Start textone two three', 'Cups out.']
  const expectText = (want: string[]) => until(() => {
    assert.deepEqual(texts(stored.body), want, 'stored text')
    assert.deepEqual(b.shown(), want, 'text in the editor that pasted')
  })
  await expectText(split)
  await b.history()
  await expectText(undone)
  await b.history(true)
  await expectText(split)
  await b.history()
  await expectText(undone)
})
