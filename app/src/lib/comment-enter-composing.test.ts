// The Enter that accepts an input method's word (Japanese, Chinese, Korean) never sends the comment,
// and never picks from the list of users (components/Comments.tsx Composer, the one box behind every
// comment, reply and edit). The real composer, mounted in happy-dom (as typed-tag-kept.test.ts).
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, useState, type KeyboardEvent as Key, type ReactElement} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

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

const {Composer} = await import('../components/Comments.tsx')
const {DescriptionBox} = await import('../components/TaskFields.tsx')
const {PageLayer} = await import('../components/FocusScopes.tsx')
const {peopleQuery} = await import('./people.ts')
const {meQuery} = await import('./session.ts')
const {createRoot} = await import('react-dom/client')

/** What the browser says of the Enter that accepts the word. */
const ACCEPTS = [
  ['while the word is composed', {isComposing: true, keyCode: 229}],
  ['as Safari sends it, right after the composition ended', {isComposing: false, keyCode: 229}],
] as const

async function mount(props: {compact?: boolean; initial?: string} = {}, around = (composer: ReactElement) => composer) {
  const sent: string[] = []
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(meQuery.queryKey, {email: 'me@example.test'} as never)
  qc.setQueryData(peopleQuery.queryKey, {people: ['kari@example.test'], names: {}} as never)
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el as unknown as Element)
  const composer = h(Composer, {label: 'Comment', placeholder: '', onSend: async (message: string) => void sent.push(message), ...props})
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, around(composer))))
  const box = [...document.querySelectorAll('textarea')].at(-1)! // on the page itself through a portal
  return {
    el,
    sent,
    box,
    type: (text: string) =>
      act(async () => {
        box.focus()
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')!.set!.call(box, text)
        box.setSelectionRange(text.length, text.length)
        box.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
      }),
    /** Presses Enter; true when the composer took the key from the browser. */
    enter: async (init: {isComposing?: boolean; keyCode?: number; shiftKey?: boolean} = {}) => {
      const e = new win.KeyboardEvent('keydown', {key: 'Enter', keyCode: 13, bubbles: true, cancelable: true, ...init})
      await act(async () => void box.dispatchEvent(e as unknown as Event))
      return e.defaultPrevented
    },
    unmount: async () => (await act(async () => root.unmount()), el.remove()),
  }
}

for (const [when, accept] of ACCEPTS) {
  for (const [name, props] of [['a comment', {}], ['a reply', {compact: true}], ['an edited comment', {compact: true, initial: '日本'}]] as const)
    test(`Enter ${when} does not send ${name}; the next Enter does, once`, async () => {
      const f = await mount(props)
      await f.type('日本語')
      const taken = await f.enter(accept)
      assert.deepEqual(f.sent, [])
      assert.equal(taken, false, "the key is the input method's")
      assert.equal(f.box.value, '日本語')
      await f.enter()
      assert.deepEqual(f.sent, ['日本語'])
      await f.unmount()
    })

  test(`Enter ${when} picks nobody from the list of users; the next Enter does`, async () => {
    const f = await mount()
    await f.type('@ka')
    assert.equal(f.el.querySelectorAll('[role="option"]').length, 1, 'the list is open')
    await f.enter(accept)
    assert.equal(f.box.value, '@ka')
    await f.enter()
    assert.match(f.box.value, /^@kari@example\.test/)
    assert.deepEqual(f.sent, [])
    await f.unmount()
  })
}

// The document pane around the box runs a plugin action's own `shortcut` on a key nobody took
// (DocumentPane.tsx docShortcut), and one may be Enter. React takes the key there through a portal too.
for (const [where, layer] of [
  ['around the box', (composer: ReactElement) => composer],
  ['around the box drawn on the page (PageLayer)', (composer: ReactElement) => h(PageLayer, {box: {className: 'comment-layer', style: {}}, children: composer})],
] as const)
  for (const [when, accept] of ACCEPTS)
    test(`Enter ${when} runs no Enter shortcut ${where}`, async () => {
      let heard = 0
      let ran = 0
      const onKeyDown = (e: Key) => {
        heard++
        if (e.key === 'Enter' && !e.shiftKey && !e.defaultPrevented) (e.preventDefault(), ran++)
      }
      const f = await mount({}, (composer) => h('div', {onKeyDown}, layer(composer)))
      await f.type('日本語')
      await f.enter({shiftKey: true})
      assert.equal(heard, 1, 'the shortcut hears the keys typed in the box')
      const taken = await f.enter(accept)
      assert.equal(ran, 0, 'no shortcut on the Enter that accepts the word')
      assert.equal(taken, false, "the key is the input method's")
      await f.enter()
      assert.equal(ran, 0, 'none on the Enter that sends')
      assert.deepEqual(f.sent, ['日本語'])
      await f.unmount()
    })

test('Enter sends and Shift+Enter does not, as before', async () => {
  const f = await mount()
  await f.type('Hei')
  assert.equal(await f.enter({shiftKey: true}), false, "the new line is the browser's")
  assert.deepEqual(f.sent, [])
  assert.equal(await f.enter(), true)
  assert.deepEqual(f.sent, ['Hei'])
  assert.equal(f.box.value, '')
  await f.unmount()
})

function Description() {
  const [value, onChange] = useState('')
  return h(DescriptionBox, {value, onChange, rows: 3})
}

for (const where of ['comment', 'task description']) {
  for (const pick of ['Enter', 'Tab', 'mouse', 'ordinary Enter']) {
    test(`${where}: choosing a mention with ${pick} keeps the following sentence`, async () => {
      const f = await mount({}, (composer) => where === 'comment' ? composer : h(Description))
      try {
        await f.type('@ka Please keep this sentence')
        const {box} = f
        await act(async () => {
          box.setSelectionRange(3, 3)
          box.click()
        })
        const option = f.el.querySelector('[role="option"]')
        assert.ok(option)
        if (pick !== 'ordinary Enter') {
          await act(async () => {
            box.dispatchEvent(new win.KeyboardEvent('keydown', {key: 'End', bubbles: true}) as unknown as Event)
            // happy-dom does not move the caret for End.
            box.setSelectionRange(box.value.length, box.value.length)
          })
        }
        if (pick === 'mouse') {
          await act(async () => void option.dispatchEvent(new win.MouseEvent('mousedown', {bubbles: true, cancelable: true}) as unknown as Event))
        } else if (pick === 'Tab') {
          await act(async () => void box.dispatchEvent(new win.KeyboardEvent('keydown', {key: 'Tab', bubbles: true, cancelable: true}) as unknown as Event))
        } else await f.enter()
        assert.match(box.value, /^@kari@example\.test +Please keep this sentence$/)
        assert.deepEqual(f.sent, [])
      } finally {
        await f.unmount()
      }
    })
  }
}
