// J54: a file type with fields of its own (description) shows them under the file box, and typing in
// one stores the value beside the asset. Mounted in happy-dom (as held-press-mount.test.ts): the frame
// as DocEditors.tsx draws it, around the real file input, with an in-test field definition.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, useState} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

register('./tsx.hooks.mjs', import.meta.url)
globalThis.fetch = async () => {
  throw new Error('no network in this test')
}
const win = new Window({url: 'http://localhost/structure/fieldTypes;f1'})
const g = globalThis as Record<string, unknown>
for (const k of Object.getOwnPropertyNames(win)) {
  if (k in globalThis) continue
  try {
    g[k] = (win as unknown as Record<string, unknown>)[k]
  } catch {}
}
for (const k of ['window', 'document', 'location', 'getSelection', 'requestAnimationFrame', 'cancelAnimationFrame']) Object.defineProperty(globalThis, k, {configurable: true, writable: true, value: k === 'window' ? win : (win as unknown as Record<string, unknown>)[k]})
g.IS_REACT_ACT_ENVIRONMENT = true
after(() => win.happyDOM.close())

const {FileFrame} = await import('../components/FileFrame.tsx')
const {FileInput} = await import('../components/FileInput.tsx')
const {createRoot} = await import('react-dom/client')

const asset = {_type: 'reference', _ref: 'asset-f1'}

/** Types into a React input as the browser does: the value set natively, then its input event. */
function type(input: HTMLInputElement, text: string) {
  for (const ch of text) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, input.value + ch)
    input.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  }
}

async function mount(field: Record<string, unknown>, initial: unknown) {
  const values: unknown[] = []
  function Field() {
    const [value, setValue] = useState<unknown>(initial)
    const props = {id: 'attachment', field, value, onChange: (v: unknown) => (values.push(v), setValue(v)), openRef: {current: null}}
    return h(FileFrame, props as never, h(FileInput, props as never))
  }
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el as unknown as Element)
  const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h('div', {className: 'doc-main'}, h(Field)))))
  return {el, values, done: () => act(async () => root.unmount())}
}

test("a file field's own fields show under the file box, and a change keeps the asset", async () => {
  const field = {name: 'attachment', type: 'file', title: 'Attachment', fields: [{name: 'description', type: 'string', title: 'Description'}]}
  const f = await mount(field, {_type: 'file', asset, description: 'Old'})
  const frame = f.el.querySelector('.file-frame')
  assert.ok(frame, 'the file is drawn in a frame')
  assert.ok(frame.querySelector('.file-input'), 'the file box is inside the frame')
  const input = f.el.querySelector<HTMLInputElement>('[id="attachment.description"]')
  assert.ok(input, 'the description input is drawn')
  assert.equal(input.value, 'Old', 'it shows the stored value')
  assert.ok(input.compareDocumentPosition(frame.querySelector('.file-input')!) & 2, 'it sits under the file box')
  input.focus()
  await act(async () => type(input, ' and new'))
  assert.deepEqual(f.values.at(-1), {_type: 'file', asset, description: 'Old and new'}, 'the description is stored beside the asset')
  await f.done()
})

test('a file field without fields of its own draws the file box alone', async () => {
  const f = await mount({name: 'attachment', type: 'file', title: 'Attachment'}, {_type: 'file', asset})
  assert.ok(!f.el.querySelector('.file-frame'))
  assert.ok(f.el.querySelector('.doc-main > .file-input'), 'the box sits where it did')
  await f.done()
})

test("a read-only file field's own fields are read-only", async () => {
  const field = {name: 'attachment', type: 'file', title: 'Attachment', fields: [{name: 'description', type: 'string'}]}
  const values: unknown[] = []
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el as unknown as Element)
  const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
  const props = {id: 'attachment', field, value: {_type: 'file', asset}, onChange: (v: unknown) => values.push(v), readOnly: true, openRef: {current: null}}
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(FileFrame, props as never, h(FileInput, props as never)))))
  const input = el.querySelector<HTMLInputElement>('[id="attachment.description"]')
  assert.ok(input?.readOnly || input?.disabled, 'the description cannot be typed in')
  await act(async () => root.unmount())
})
