import assert from 'node:assert/strict'
import {register} from 'node:module'
import {test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {Field} from './data.ts'
import type {PtBlock} from './pt-value.ts'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/'})
const browser = win as unknown as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globalThis)) (globalThis as Record<string, unknown>)[name] = browser[name]
}
for (const [name, value] of Object.entries({window: win, document: win.document, getSelection: win.getSelection, InputEvent: win.InputEvent, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
Object.defineProperty(win.InputEvent.prototype, 'getTargetRanges', {value: () => []})

const {default: PortableTextInput} = await import('../components/PortableTextInput.tsx')
const {schemasQuery} = await import('./data.ts')
const {createRoot} = await import('react-dom/client')
const field: Field = {name: 'body', type: 'richText', format: 'portableText'}
const block = (_key: string, text: string) => ({_type: 'block', _key, style: 'normal', markDefs: [], children: [{_type: 'span', _key: `${_key}s`, text, marks: []}]})

async function until(check: () => boolean, message: string) {
  for (let i = 0; i < 100; i++) {
    if (check()) return
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
  }
  assert.fail(message)
}

test("the next words go after the text moved into the other editor's pasted paragraph", async () => {
  const before = [block('p0', 'Kettle on.'), block('p1', 'Start text'), block('p2', 'Cups out.')]
  const after = [before[0]!, block('p1', 'Start QQ'), block('new', 'rrtext'), before[2]!]
  const qc = new QueryClient({defaultOptions: {queries: {enabled: false, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [])
  const box = win.document.createElement('div')
  win.document.body.append(box)
  const root = createRoot(box as unknown as Element)
  const render = (value: PtBlock[]) => act(async () => root.render(h(QueryClientProvider, {client: qc}, h(PortableTextInput, {
    id: 'body', field, value, onChange: () => {}, openRef: () => ({href: '', active: false, selected: false}),
  }))))
  const texts = () => [...box.querySelectorAll('.pt-block')].map((el) => el.textContent)
  const carets: {focus: {path: {_key?: string}[]; offset: number}}[] = []
  Object.assign(win, {__ptCarets: carets})
  try {
    await render(before)
    await until(() => !!box.querySelector('.pt-input[data-ready]'), 'the editor is ready')
    const editor = box.querySelector<InstanceType<typeof win.HTMLElement>>('[contenteditable="true"]')!
    await act(async () => {
      editor.focus()
      const text = editor.querySelectorAll('[data-pt-text]')[1]!.firstChild!
      win.getSelection()!.collapse(text, 'Start text'.length)
      win.document.dispatchEvent(new win.Event('selectionchange'))
    })
    await until(() => carets.some((s) => s?.focus.path[0]?._key === 'p1' && s.focus.offset === 'Start text'.length), 'the editor has the caret after Start text')
    await render(after)
    await until(() => texts()[2] === 'rrtext', 'the other editor’s paste has arrived')
    await act(async () => {
      editor.dispatchEvent(new win.InputEvent('beforeinput', {inputType: 'insertText', data: ' six', bubbles: true, cancelable: true}))
    })
    assert.deepEqual(texts(), ['Kettle on.', 'Start QQ', 'rrtext six', 'Cups out.'])
  } finally {
    await act(async () => root.unmount())
    qc.clear()
    await win.happyDOM.close()
  }
})
