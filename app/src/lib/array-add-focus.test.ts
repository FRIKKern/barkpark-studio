// Two open documents can give their inputs the same path. Type through the actual
// focus after Add item, without selecting or focusing the intended input for it.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/'})
const g = globalThis as Record<string, unknown>
for (const k of Object.getOwnPropertyNames(win)) if (!(k in g)) g[k] = (win as unknown as Record<string, unknown>)[k]
Object.assign(g, {
  window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true,
  fetch: async () => { throw new Error('no network in this test') },
})
after(() => win.happyDOM.close())

const {StringArrayInput} = await import('../components/ArrayInputs.tsx')
const {createRoot} = await import('react-dom/client')

async function mount(t: TestContext, ...docs: string[][]) {
  const host = document.body.appendChild(document.createElement('main'))
  const root = createRoot(host)
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  // Let the test decide when the form draws an edit and when the next frame runs.
  const frames: FrameRequestCallback[] = []
  t.mock.method(globalThis, 'requestAnimationFrame', (fn: FrameRequestCallback) => frames.push(fn))
  const frame = () => act(async () => {
    for (const fn of frames.splice(0)) fn(performance.now())
  })
  const draw = () => act(async () => {
    root.render(docs.map((value, i) => h('section', {key: i}, h(StringArrayInput, {
      id: 'navn', value, onChange: (next: unknown) => { docs[i] = next as string[] },
    }))))
  })
  await draw()
  const pane = host.querySelectorAll('section')[docs.length - 1]
  const add = pane.querySelector<HTMLButtonElement>('.add-item')!
  await act(async () => { add.focus(); add.click() })
  return {docs, pane, add, draw, frame}
}

async function typeInNewRow(pane: Element, index: number) {
  const active = document.activeElement
  assert.ok(active instanceof HTMLInputElement && pane.contains(active), 'the input in the pane that added the row has focus')
  assert.equal(active.id, `navn[${index}]`)
  await act(async () => {
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(active, 'Liv')
    active.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  })
}

test('Add item on the right keeps typing there even with the same empty row on the left', async (t) => {
  const {docs, pane, draw, frame} = await mount(t, ['Ada', ''], ['Bo'])
  assert.deepEqual(docs, [['Ada', ''], ['Bo', '']])
  await draw()
  await frame()
  await typeInNewRow(pane, 1)
  assert.deepEqual(docs, [['Ada', ''], ['Bo', 'Liv']])
})

test('one document still focuses its first row when the edit arrives a frame late', async (t) => {
  const {docs, pane, draw, frame} = await mount(t, [])
  await frame()
  await draw()
  await frame()
  await typeInNewRow(pane, 0)
  assert.deepEqual(docs, [['Liv']])
})

test('if the add is undone before focus, a matching row in another document cannot take it', async (t) => {
  const {docs, add, draw, frame} = await mount(t, ['Ada'], ['Bo'])
  await draw()
  assert.deepEqual(docs, [['Ada'], ['Bo', '']])
  docs[1] = ['Bo']
  docs[0] = ['Ada', 'Eli']
  await draw()
  await frame()
  assert.ok(document.activeElement === add)
  assert.deepEqual(docs, [['Ada', 'Eli'], ['Bo']])
})
