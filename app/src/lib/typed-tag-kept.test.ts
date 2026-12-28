// A tag typed without Enter, and a half-typed colour, are never lost unsaid (components/ArrayInputs.tsx
// TagsInput, NativeInputs.tsx ColorInput): leaving the box commits them, once; until then they count as
// unsaved (hasUnsaved, B11's prompt), as DateTimeInput's text does; a box taken off the page (Back,
// another document) or closed with Escape commits first; and Mod+Z undoes the text, not another field.
// The real inputs, mounted in happy-dom (as file-fields-mount.test.ts).
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, useState, type ComponentType, type ReactElement, type ReactNode} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'

register('./tsx.hooks.mjs', import.meta.url)
globalThis.fetch = async () => {
  throw new Error('no network in this test')
}
const win = new Window({url: 'http://localhost/structure/post;p1'})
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

const {DocIdContext, EditPathContext, FormDisabledContext} = await import('../components/Fields.tsx')
const {TagsInput} = await import('../components/ArrayInputs.tsx')
const {ColorInput} = await import('../components/NativeInputs.tsx')
const {BlockObjectDialog} = await import('../components/BlockObjectDialog.tsx')
const {ToastHost} = await import('../components/Toasts.tsx')
const {hasUnsaved} = await import('./edits.ts')
const {schemasQuery} = await import('./data.ts')
const {meQuery} = await import('./session.ts')
const {changeAt} = await import('./paths.ts')
const {createRoot} = await import('react-dom/client')

type Input = ComponentType<{id: string; value: unknown; onChange: (v: unknown) => void; readOnly?: boolean}>
const Tags = TagsInput as Input
const Color = ColorInput as Input

const client = () => new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})

async function render(node: ReactNode, qc = client()) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el as unknown as Element)
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, node)))
  return {el, unmount: async () => (await act(async () => root.unmount()), el.remove())}
}

/** The text box: a tag's, or the colour's hex box (not the picker beside it). */
const boxIn = (el: Element) => {
  const box = el.querySelector<HTMLInputElement>('.tags-input, .color-field input.mono')
  assert.ok(box, 'the box is drawn')
  return box
}
/** Types `text` as the box's whole text, as the browser does: the value set natively, then its input event. */
const typeIn = (box: HTMLInputElement, text: string) =>
  act(async () => {
    box.focus()
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')!.set!.call(box, text)
    box.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  })
const press = (box: HTMLInputElement, key: string, mods: {ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean} = {}) =>
  act(async () => void box.dispatchEvent(new win.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true, ...mods}) as unknown as Event))

/**
 * The box loses focus and stays the document's active element, as the browser does it when the whole
 * window loses focus (`page` false), or, in some, on a click in a frame in the page (`page` true).
 */
const loseFocus = async (box: HTMLInputElement, {page}: {page: boolean}) => {
  assert.ok(document.activeElement === box, 'the caret is in the box')
  Object.defineProperty(document, 'hasFocus', {configurable: true, value: () => page})
  try {
    await act(async () => {
      box.dispatchEvent(new win.FocusEvent('focusout', {bubbles: true}) as unknown as Event)
      await new Promise((done) => setTimeout(done, 0))
    })
  } finally {
    Reflect.deleteProperty(document, 'hasFocus')
  }
}

/**
 * One input in a stand-in for the pane: its form flushes on blur, its Publish reads the value, and
 * its Mod+Z undoes another field unless the key was taken (DocumentPane.tsx).
 */
async function mount(Input: Input, start: unknown, {lockedBy = 'field'}: {lockedBy?: 'field' | 'form'} = {}) {
  const values: unknown[] = []
  const log: string[] = []
  let setOutside!: (v: unknown) => void
  let setLocked!: (on: boolean) => void
  function Pane(): ReactElement {
    const [value, setValue] = useState<unknown>(start)
    const [locked, lock] = useState(false)
    setOutside = setValue
    setLocked = lock
    const input = h(Input, {id: 'f', value, readOnly: locked && lockedBy === 'field', onChange: (v) => (values.push(v), log.push('change'), setValue(v))})
    return h(
      'div',
      {
        onKeyDown: (e) => {
          if ((e.metaKey || e.ctrlKey) && ['z', 'y'].includes(e.key.toLowerCase()) && !e.defaultPrevented) log.push(e.shiftKey ? 'other field redone' : 'other field undone')
        },
      },
      h('div', {onBlur: () => void log.push('flush')}, h(FormDisabledContext.Provider, {value: locked && lockedBy === 'form'}, input)),
      h('button', {type: 'button', className: 'publish', onClick: () => void log.push(`publish ${JSON.stringify(value)}`)}),
    )
  }
  const {el, unmount} = await render(h(Pane))
  return {
    el,
    values,
    log,
    box: () => boxIn(el),
    type: (text: string) => typeIn(boxIn(el), text),
    press: (key: string, mods?: Parameters<typeof press>[2]) => press(boxIn(el), key, mods),
    leave: () => act(async () => boxIn(el).blur()),
    /** Another window comes in front, and this one again. */
    windowAway: () => loseFocus(boxIn(el), {page: false}),
    windowBack: () => act(async () => void boxIn(el).dispatchEvent(new win.FocusEvent('focusin', {bubbles: true}) as unknown as Event)),
    click: (selector: string) => act(async () => el.querySelector<HTMLButtonElement>(selector)!.click()),
    /** Someone else's change comes in. */
    outside: (v: unknown) => act(async () => setOutside(v)),
    lock: (on: boolean) => act(async () => setLocked(on)),
    unmount,
  }
}

test('a typed tag is added once when the box is left, and is unsaved until then', async () => {
  const f = await mount(Tags, ['a'])
  assert.equal(hasUnsaved(), false)
  await f.type('nyhet')
  assert.equal(hasUnsaved(), true, 'typed and not left yet')
  assert.deepEqual(f.values, [])
  await f.leave()
  assert.deepEqual(f.values, [['a', 'nyhet']])
  assert.equal(f.box().value, '')
  assert.equal(hasUnsaved(), false)
  await f.leave()
  assert.equal(f.values.length, 1)
  await f.unmount()
  assert.equal(f.values.length, 1, 'nothing more as it goes')
})

test('Enter, then leaving the box, adds the tag once', async () => {
  const f = await mount(Tags, undefined)
  await f.type(' nyhet ')
  await f.press('Enter')
  await f.leave()
  assert.deepEqual(f.values, [['nyhet']])
  assert.equal(hasUnsaved(), false)
  await f.unmount()
})

test('spaces alone add nothing and are not unsaved; a tag already there is added as Enter adds it', async () => {
  const f = await mount(Tags, ['a'])
  await f.type('   ')
  assert.equal(hasUnsaved(), false)
  await f.leave()
  assert.deepEqual(f.values, [])
  await f.type('a')
  await f.press('Enter')
  assert.deepEqual(f.values, [['a', 'a']])
  await f.outside(['a'])
  assert.equal(f.el.querySelectorAll('.tag').length, 1)
  await f.type('a')
  await f.leave()
  assert.deepEqual(f.values, [['a', 'a'], ['a', 'a']], 'left: added once more, as by Enter')
  assert.equal(f.el.querySelectorAll('.tag').length, 2)
  await f.unmount()
})

test('× on another tag while a tag is typed: the one goes, the typed one is added', async () => {
  const f = await mount(Tags, ['a', 'b'])
  await f.type('nyhet')
  await f.leave() // the press on × leaves the box first
  await f.click('button[aria-label="Remove a"]')
  assert.deepEqual(f.values.at(-1), ['b', 'nyhet'])
  await f.unmount()
})

for (const [name, Input, start, text, stored] of [['tag', Tags, ['a'], 'nyhet', ['a', 'nyhet']], ['colour', Color, '#000000', 'FF6347', '#ff6347']] as const) {
  test(`a press on Publish with a ${name} typed: it is written before the form is sent, and Publish has it`, async () => {
    const f = await mount(Input, start)
    await f.type(text)
    await f.leave()
    await f.click('.publish')
    assert.deepEqual(f.log, ['change', 'flush', `publish ${JSON.stringify(stored)}`])
    await f.unmount()
  })

  test(`a ${name} typed in a box taken off the page (Back) is written once, and is no longer unsaved`, async () => {
    const f = await mount(Input, start)
    await f.type(text)
    assert.equal(hasUnsaved(), true)
    await f.unmount()
    assert.deepEqual(f.values, [stored])
    assert.equal(hasUnsaved(), false)
    // The next document's box starts with its own value: nothing of the last one's text.
    const next = await mount(Input, start)
    assert.equal(next.box().value, Input === Tags ? '' : start)
    await next.leave()
    assert.deepEqual(next.values, [])
    await next.unmount()
  })

  test(`a ${name} typed when the page is hidden is written`, async () => {
    const f = await mount(Input, start)
    await f.type(text)
    Object.defineProperty(document, 'visibilityState', {configurable: true, value: 'hidden'})
    try {
      await act(async () => void document.dispatchEvent(new win.Event('visibilitychange') as unknown as Event))
    } finally {
      Reflect.deleteProperty(document, 'visibilityState')
    }
    assert.deepEqual(f.values, [stored])
    assert.equal(hasUnsaved(), false)
    await f.unmount()
    assert.equal(f.values.length, 1)
  })

  test(`another window in front halfway through a ${name}: nothing is written, it is still unsaved, and the rest of it goes on from there`, async () => {
    const f = await mount(Input, start)
    await f.type(text.slice(0, 3))
    await f.windowAway()
    assert.deepEqual(f.values, [])
    assert.equal(f.box().value, text.slice(0, 3))
    assert.equal(hasUnsaved(), true, 'closing the tab still asks')
    await f.windowBack()
    await f.type(text)
    await f.press('Enter')
    assert.deepEqual(f.values, [stored])
    assert.equal(hasUnsaved(), false)
    await f.unmount()
    assert.equal(f.values.length, 1)
  })

  test(`a ${name} typed before another window came in front is written once when the box is then left`, async () => {
    const f = await mount(Input, start)
    await f.type(text)
    await f.windowAway()
    await f.windowBack()
    assert.deepEqual(f.values, [])
    await f.leave()
    assert.deepEqual(f.values, [stored])
    assert.equal(hasUnsaved(), false)
    await f.unmount()
    assert.equal(f.values.length, 1)
  })

  test(`a ${name} typed in a box that goes while another window is in front is written once`, async () => {
    const f = await mount(Input, start)
    await f.type(text)
    await f.windowAway()
    assert.deepEqual(f.values, [])
    await f.unmount()
    assert.deepEqual(f.values, [stored])
    assert.equal(hasUnsaved(), false)
  })

  test(`a click in a frame in the page (the preview) with a ${name} typed leaves the box: it is written`, async () => {
    const f = await mount(Input, start)
    await f.type(text)
    await loseFocus(f.box(), {page: true})
    assert.deepEqual(f.values, [stored])
    assert.equal(hasUnsaved(), false)
    await f.unmount()
    assert.equal(f.values.length, 1)
  })

  for (const lockedBy of ['field', 'form'] as const)
    test(`a ${name} typed in a box locked meanwhile (by its ${lockedBy}) writes nothing, and its text stays to be read`, async () => {
      const f = await mount(Input, start, {lockedBy})
      await f.type(text)
      await f.lock(true)
      assert.equal(hasUnsaved(), false)
      await f.leave()
      assert.equal(f.box().value, text)
      await f.lock(false)
      assert.equal(hasUnsaved(), true, 'open again: still to be saved')
      await f.lock(true)
      await f.unmount()
      assert.deepEqual(f.values, [])
    })

  test(`Mod+Z with a ${name} typed takes the text back and no other field; the next one is the document's`, async () => {
    for (const mod of [{metaKey: true}, {ctrlKey: true}]) {
      const f = await mount(Input, start)
      const rest = f.box().value
      await f.type(text)
      await f.press('z', mod)
      assert.equal(f.box().value, rest)
      assert.equal(hasUnsaved(), false)
      await f.press('Z', {...mod, shiftKey: true})
      assert.equal(f.box().value, text, 'Redo brings the text back')
      assert.equal(hasUnsaved(), true)
      await f.press('Z', {...mod, shiftKey: true})
      assert.equal(f.box().value, text, 'nothing more to redo here, nor in another field')
      await f.press('z', mod)
      assert.deepEqual(f.log, [])
      await f.press('z', mod)
      assert.deepEqual(f.log, ['other field undone'])
      await f.press('Z', {...mod, shiftKey: true})
      assert.deepEqual(f.log, ['other field undone', 'other field redone'], "the document's undo is redone, not the text")
      await f.leave()
      assert.deepEqual(f.values, [])
      await f.unmount()
    }
  })

  test(`the browser's own Undo (the Edit menu) with a ${name} typed never reaches the pane`, async () => {
    const f = await mount(Input, start)
    const rest = f.box().value
    let reached = 0
    f.el.addEventListener('beforeinput', () => reached++, true) // as DocumentPane listens
    const undo = () => act(async () => void f.box().dispatchEvent(new win.InputEvent('beforeinput', {inputType: 'historyUndo', bubbles: true, cancelable: true}) as unknown as Event))
    await f.type(text)
    await undo()
    assert.equal(f.box().value, rest)
    assert.equal(reached, 0)
    await undo()
    assert.equal(reached, 1, "with no text typed it is the document's")
    await f.unmount()
    assert.deepEqual(f.values, [])
  })
}

test("someone else's change to the list while a tag is typed: theirs stays, and the tag is added to it", async () => {
  const f = await mount(Tags, ['a'])
  await f.type('nyhet')
  await f.outside(['a', 'theirs'])
  assert.equal(f.box().value, 'nyhet')
  await f.leave()
  assert.deepEqual(f.values, [['a', 'theirs', 'nyhet']])
  await f.unmount()
})

test('a colour that cannot be read stays in the box, unsaved; taken off the page it is never written, and that is said', async () => {
  const said = await render(h(ToastHost))
  const f = await mount(Color, '#000000')
  await f.type('ff63')
  await f.leave()
  assert.equal(f.box().value, 'ff63')
  assert.equal(hasUnsaved(), true)
  assert.equal(said.el.querySelector('.toast'), null)
  await f.unmount()
  assert.deepEqual(f.values, [])
  assert.equal(hasUnsaved(), false)
  const toast = said.el.querySelector('.toast')
  assert.match(toast?.textContent ?? '', /Not saved: Not a hex colour.*ff63/)
  await act(async () => toast!.querySelector<HTMLButtonElement>('.toast-close')!.click())
  await said.unmount()
})

test('a colour typed as it is stored is not unsaved, and a cleared one unsets the field', async () => {
  const f = await mount(Color, '#ff6347')
  await f.type('#ff6347')
  assert.equal(hasUnsaved(), false)
  await f.type('')
  assert.equal(hasUnsaved(), true)
  await f.leave()
  assert.deepEqual(f.values, [undefined])
  assert.equal(hasUnsaved(), false)
  await f.unmount()
})

for (const gone of [false, true])
  test(`a tag typed in a list item's box as it goes: ${gone ? 'an item someone removed does not come back' : 'it lands in its own item'}`, async () => {
    const id = 'cards[_key=="c"].tags'
    const qc = client()
    const doc = {_id: 'drafts.p1', _publishedId: 'p1', _type: 'post', cards: [{_key: 'c', tags: ['a']}]}
    qc.setQueryData(['doc', 'p1'], doc)
    const editPath = (path: string, change: unknown) => void qc.setQueryData(['doc', 'p1'], (now: typeof doc | undefined) => changeAt(now!, path, change as (v: unknown) => unknown))
    const f = await render(h(DocIdContext.Provider, {value: 'p1'}, h(EditPathContext.Provider, {value: editPath}, h(Tags, {id, value: ['a'], onChange: () => assert.fail('not through a list it no longer knows')}))), qc)
    await typeIn(boxIn(f.el), 'nyhet')
    // Not drawn yet: someone else's version, in the cache only.
    qc.setQueryData(['doc', 'p1'], {...doc, cards: gone ? [] : [{_key: 'c', tags: ['a', 'theirs']}]})
    await f.unmount()
    assert.deepEqual(qc.getQueryData<typeof doc>(['doc', 'p1'])!.cards, gone ? [] : [{_key: 'c', tags: ['a', 'theirs', 'nyhet']}])
  })

for (const [name, Input, start, text, stored] of [['tag', Tags, ['a'], 'nyhet', ['a', 'nyhet']], ['colour', Color, '#000000', 'ff6347', '#ff6347']] as const)
  test(`a ${name} typed in one list item's box, which then shows the next item (Back): it lands in the first, never the next`, async () => {
    const writes: [string, unknown][] = []
    let show!: (id: string) => void
    function Item() {
      const [id, setId] = useState('one')
      show = setId
      return h(Input, {id, value: start, onChange: (v) => writes.push([id, v])})
    }
    const f = await render(h(Item))
    await typeIn(boxIn(f.el), text)
    await act(async () => show('two'))
    assert.deepEqual(writes, [['one', stored]])
    assert.equal(boxIn(f.el).value, name === 'tag' ? '' : start)
    assert.equal(hasUnsaved(), false)
    await f.unmount()
    assert.equal(writes.length, 1)
  })

for (const [type, start, text, stored] of [['tags', ['a'], 'nyhet', ['a', 'nyhet']], ['color', '#000000', 'ff6347', '#ff6347']] as const)
  for (const way of ['Escape in', 'a press outside', 'a press outside, as another window goes from in front,'])
    test(`${way} a rich-text object's dialog keeps a ${type} text typed there`, async () => {
      const qc = client()
      qc.setQueryData(schemasQuery.queryKey, [])
      qc.setQueryData(meQuery.queryKey, {canWrite: true, canPublish: true, signIn: 'shared'} as never)
      const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: ['/structure/post;p1']})})
      const answers: unknown[] = []
      const request = {type: 'card', title: 'Card', inline: false, error: null, fields: [{name: 'it', title: 'It', type}], value: {type: 'card', it: start}}
      const dialog = h(BlockObjectDialog, {request, path: 'body[_key=="x"]', openRef: () => ({href: '#', selected: false, active: false}), onDone: (v: unknown) => void answers.push(v)} as never)
      const f = await render(h(RouterContextProvider, {router} as never, h('div', {className: 'doc-main'}, dialog)), qc)
      // The dialog's own focus on its first field comes two frames on: past it, so that it does not leave the box.
      for (let i = 0; i < 3; i++) await act(() => new Promise<void>((done) => void requestAnimationFrame(() => done())))
      const box = boxIn(f.el)
      await typeIn(box, text)
      if (way.includes('window')) await loseFocus(box, {page: false})
      assert.ok(document.activeElement === box, 'not left yet')
      assert.deepEqual(answers, [])
      if (way === 'Escape in') await press(box, 'Escape')
      // The press comes before the browser moves focus.
      else await act(async () => void f.el.querySelector('.dialog-backdrop')!.dispatchEvent(new win.MouseEvent('mousedown', {bubbles: true, cancelable: true}) as unknown as Event))
      assert.deepEqual(answers, [{type: 'card', it: stored}])
      await f.unmount()
    })

test('Escape outside a dialog leaves the typed text as it is', async () => {
  const f = await mount(Tags, ['a'])
  await f.type('nyhet')
  await f.press('Escape')
  assert.equal(f.box().value, 'nyhet')
  assert.deepEqual(f.values, [])
  assert.equal(hasUnsaved(), true)
  await f.leave()
  assert.deepEqual(f.values, [['a', 'nyhet']])
  await f.unmount()
})
