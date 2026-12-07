// J54: a file field whose schema declares fields of its own (description) draws them under the file box
// (components/FileBox.tsx FileFrame), as an image draws its Alt, and typing in one stores the value beside
// the asset. Mounted in happy-dom (as held-press-mount.test.ts): FileFrame, a Suspense boundary with
// FileBox as its fallback (as DocEditors.tsx draws it), and the real FileInput as a lazy component.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, lazy, Suspense, useState, type ComponentType} from 'react'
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

const {FileBox, FileFrame} = await import('../components/FileBox.tsx')
const {FileInput} = await import('../components/FileInput.tsx')
const {createRoot} = await import('react-dom/client')

const asset = {_type: 'reference', _ref: 'asset-j54'}

/** Types into a React input as the browser does: the value set natively, then its input event. */
function type(input: HTMLInputElement, text: string) {
  for (const ch of text) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, input.value + ch)
    input.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  }
}

/** A file field as the form draws it: the frame, the box meanwhile, then the real input. */
async function mount(field: Record<string, unknown>, start: unknown) {
  const values: unknown[] = []
  const Real = lazy(async () => ({default: FileInput as unknown as ComponentType<Record<string, unknown>>}))
  function Field() {
    const [value, setValue] = useState<unknown>(start)
    const props = {id: 'attachment', field, value, onChange: (v: unknown) => (values.push(v), setValue(v)), openRef: {current: null}}
    return h(FileFrame, props as never, h(Suspense, {fallback: h(FileBox, props as never)}, h(Real, props)))
  }
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el as unknown as Element)
  const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h('div', {className: 'doc-main'}, h('div', {className: 'field'}, h(Field))))))
  return {el, values, done: () => act(async () => root.unmount())}
}

test("a file field with fields of its own shows them under the file box, and typing in one keeps the asset", async () => {
  const field = {name: 'attachment', type: 'file', title: 'Attachment', fields: [{name: 'description', type: 'string', title: 'Description'}]}
  const f = await mount(field, {_type: 'file', asset, description: 'Old'})
  const input = f.el.querySelector<HTMLInputElement>('[id="attachment.description"]')
  assert.ok(input, 'the description input is drawn')
  assert.ok(f.el.querySelector('.file-frame > .file-input'), 'the file box sits inside the frame, its fields after it')
  assert.equal(input.value, 'Old', 'the stored description is shown')
  await act(async () => type(input, ' notes'))
  assert.deepEqual(f.values.at(-1), {_type: 'file', asset, description: 'Old notes'}, 'the description is stored beside the asset')
  await f.done()
})

test('a file field without fields of its own draws only the file box, as before', async () => {
  const f = await mount({name: 'attachment', type: 'file', title: 'Attachment'}, {_type: 'file', asset})
  assert.ok(!f.el.querySelector('.file-frame'), 'no frame')
  assert.ok(f.el.querySelector('.field > .file-input'), 'the box sits straight in the field')
  await f.done()
})
