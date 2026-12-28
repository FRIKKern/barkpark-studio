// Ctrl+Enter or Cmd+Enter in a box inside a rich text field is that box's: it sends the comment, replaces
// all, picks the link. Only in the text does it expand the editor and back (J35, components/Fields.tsx
// BodyCanvas). The real field and its boxes, mounted in happy-dom; Barkpark's canvas is a stand-in.
import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'

register('./tsx.hooks.mjs', import.meta.url)
const stub = (source: string) => ({url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true})
registerHooks({
  resolve(specifier, context, next) {
    const from = context.parentURL ?? ''
    if (specifier.endsWith('/lib/canvas-bundle')) return stub('export const loadCanvas = async () => {}; export const canvasAtLeast = () => false')
    if (specifier === '../lib/blocks' && from.endsWith('/PortableDocEditor.tsx')) return stub(`
      export const readBlocks = async () => ({rev: '1', blocks: [{id: 'a', type: 'paragraph', text: 'Two cups'}]})
      export const applyBlockOps = async () => { throw new Error('nothing is saved in this test') }
    `)
    if (specifier === '../lib/comments' && from.endsWith('/InlineComments.tsx')) return stub(`
      export * from ${JSON.stringify(new URL('./comments.ts', import.meta.url).href)}
      export const postComment = async ({data}) => void globalThis.did.push('comment ' + data.message)
    `)
    return next(specifier, context)
  },
})

const win = new Window({url: 'http://localhost/structure/post;p1'})
const g = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globalThis)) g[name] = (win as unknown as Record<string, unknown>)[name]
}
class Quiet extends EventTarget { close() {} }
const offline = async () => { throw new Error('no network in this test') }
for (const [name, value] of Object.entries({window: win, document: win.document, location: win.location, localStorage: win.localStorage, CSS: win.CSS, CustomEvent: win.CustomEvent, Event: win.Event, getSelection: win.getSelection.bind(win), requestAnimationFrame: (f: FrameRequestCallback) => win.setTimeout(() => f(win.performance.now()), 16), cancelAnimationFrame: win.clearTimeout, EventSource: Quiet, fetch: offline, BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
const interval = globalThis.setInterval
// The studio's page-wide clock should not keep the test process alive.
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval
after(() => win.happyDOM.close())
// happy-dom lays nothing out: a selection has a place on screen all the same.
Object.assign(win.Range.prototype, {getClientRects: () => [{}], getBoundingClientRect: () => ({top: 10, bottom: 20, left: 100, right: 200})})
Object.assign(win.document, {caretRangeFromPoint: () => null})
Object.defineProperty(win.HTMLElement.prototype, 'clientWidth', {configurable: true, get: () => 1400})

/** What the boxes did, in order. */
const did: string[] = []
g.did = did
const found = {count: 2, index: 0}
class Canvas extends win.HTMLElement {
  editBlockObject?: (request: object) => Promise<unknown>
  connectedCallback() {
    if (!this.firstChild) this.innerHTML = '<div class="ProseMirror" contenteditable="true" tabindex="0"><p data-bp-id="a">Two cups</p></div>'
  }
  setRemoteSelections() {}
  hasPendingChanges() { return false }
  setCommentRanges() {}
  commentRanges() { return [] }
  commentsInSelection() { return [] }
  resolveConflictWithServerBlocks() {}
  can() { return true }
  state() { return {marks: [], blockStyle: null, list: null, link: null} }
  run(_: string, {mark, docId, href}: {mark?: string; docId?: string; href?: string}) { return did.push(`${mark} ${docId ?? href}`), true }
  findSet() { return found }
  findState() { return found }
  findNext() { return did.push('next match'), found }
  findPrev() { return did.push('previous match'), found }
  findClear() {}
  replaceCurrent(text: string) { return did.push(`replace one with ${text}`), found }
  replaceAll(text: string) { return did.push(`replace all with ${text}`), {...found, replaced: 2} }
}
win.customElements.define('bp-paper-canvas', Canvas as never)

const {FieldView} = await import('../components/Fields.tsx')
const {CommentsContext} = await import('../components/Comments.tsx')
const {DocIdContext, DocTypeContext} = await import('../components/doc-ids.ts')
const {schemasQuery} = await import('./data.ts')
const {peopleQuery} = await import('./people.ts')
const {meQuery} = await import('./session.ts')
const {createRoot} = await import('react-dom/client')

type Box = HTMLInputElement | HTMLTextAreaElement
type Held = {ctrlKey?: boolean; metaKey?: boolean}
const wait = (ms: number) => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))))
/** Waits until `ready`, at most five seconds. */
const until = async (ready: () => unknown) => {
  for (let i = 0; i < 250 && !ready(); i++) await wait(20)
}
const find = async <T extends Element = HTMLElement>(selector: string) => {
  await until(() => document.querySelector(selector))
  return document.querySelector<T>(selector) ?? assert.fail(`no ${selector} on the page`)
}
const click = async (selector: string) => {
  const el = await find(selector)
  await act(async () => el.click())
}
/** Presses a key; true when something took it from the browser. */
const press = async (el: Element, key: string, held: Held = {}) => {
  const e = new win.KeyboardEvent('keydown', {key, code: key, bubbles: true, cancelable: true, ...held})
  await act(async () => void el.dispatchEvent(e as unknown as Event))
  await wait(40)
  return e.defaultPrevented
}
const type = async (box: Box, text: string) => {
  await act(async () => {
    box.focus()
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')!.set!.call(box, text)
    box.setSelectionRange(text.length, text.length)
    box.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  })
}
const expanded = () => !!document.querySelector('.body-canvas[data-expanded]')

/** A post's rich text field, woken by a click, with the caret in its text. */
async function open(t: TestContext) {
  did.length = 0
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [])
  qc.setQueryData(meQuery.queryKey, {email: 'me@example.test', canWrite: true, canPublish: true, signIn: 'shared'} as never)
  qc.setQueryData(peopleQuery.queryKey, {people: [], names: {}} as never)
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc}, history: createMemoryHistory({initialEntries: ['/']})})
  await router.load()
  const el = document.createElement('div')
  el.className = 'pane doc'
  document.body.append(el)
  const root = createRoot(el)
  t.after(async () => { await act(async () => root.unmount()); el.remove(); qc.clear() })
  const props = {
    field: {name: 'body', title: 'Body', type: 'richText', editor: 'blocks', blocks: {annotations: [{name: 'link'}, {name: 'internalLink'}]}},
    path: 'body', value: {blocks: [{id: 'a', type: 'paragraph', text: 'Two cups'}]}, onChange: () => {}, openRef: () => ({href: '/', selected: false, active: false}),
  }
  const comments = {docId: 'p1', docType: 'post', threads: [], open: () => {}, select: () => {}}
  await act(async () => root.render(
    h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, h(CommentsContext.Provider, {value: comments as never},
      h(DocIdContext.Provider, {value: 'p1'}, h(DocTypeContext.Provider, {value: 'post'}, h('div', {className: 'doc-main'}, h(FieldView, props as never))))))),
  ))
  await click('.body-canvas')
  const canvas = await find<HTMLElement>('bp-paper-canvas') as unknown as Canvas
  Object.assign(canvas, {wikilinkSource: async () => [{title: 'Ada', id: 'ada', type: 'author'}]})
  const text = await find('.ProseMirror')
  await act(async () => text.focus())
  await find('bp-paper-canvas[format-bubble="off"]') // the toolbar has found the canvas
  await find('.body-toolbar-tools:not([disabled])') // and the focus in the field
  return {canvas, text}
}
type Page = Awaited<ReturnType<typeof open>>

/** Each box: how it opens, what is typed in it, and what it says Ctrl/Cmd+Enter does. */
const BOXES: {where: string; does: string; box: (page: Page) => Promise<Box>; words: string; /** What shows once the box can answer Enter. */ ready?: string; then: string[]}[] = [
  {
    where: 'the comment on a piece of text', does: 'sends it',
    box: async ({canvas, text}) => {
      await act(async () => {
        getSelection()!.selectAllChildren(text.querySelector('p')!)
        canvas.dispatchEvent(new win.CustomEvent('bp-canvas-selection', {detail: {anchor: {blockId: 'a', offset: 0}, head: {blockId: 'a', offset: 8}}}))
      })
      await click('.inline-comment-add')
      return find<Box>('.comment-popover.inline textarea')
    },
    words: 'Three?', then: ['comment Three?'],
  },
  {
    where: 'Replace with', does: 'replaces all',
    box: async ({text}) => (await press(text, 'h', {ctrlKey: true}), find<Box>('[aria-label="Replace with"]')),
    words: 'mugs', then: ['replace all with mugs'],
  },
  {
    where: 'Find', does: 'goes to the next match',
    box: async ({text}) => (await press(text, 'f', {ctrlKey: true}), find<Box>('[aria-label="Find"]')),
    words: 'cups', then: ['next match'],
  },
  {
    where: 'the search for an internal link', does: 'links to the document',
    box: async () => (await click('[aria-label="Internal link"]'), find<Box>('.body-doclink input')),
    words: 'Ada', ready: '.body-doclink [role="option"]', then: ['wikilink ada'],
  },
  {
    where: "a link's address", does: 'sets it',
    box: async () => (await click('.body-toolbar [aria-label="Link"]'), find<Box>('.body-link input')),
    words: 'https://example.test/', then: ['link https://example.test/'],
  },
]
const KEYS: [string, Held][] = [['Ctrl+Enter', {ctrlKey: true}], ['Cmd+Enter', {metaKey: true}]]
const LIMIT = {timeout: 20_000}

for (const [keys, held] of KEYS) {
  for (const {where, does, box, words, ready, then} of BOXES)
    test(`${keys} in ${where} ${does}, and the editor keeps its size`, LIMIT, async (t) => {
      const input = await box(await open(t))
      await type(input, words)
      if (ready) await find(ready)
      assert.deepEqual({did, expanded: expanded()}, {did: [], expanded: false})
      const taken = await press(input, 'Enter', held)
      await until(() => did.length || expanded())
      assert.deepEqual({did, expanded: expanded(), taken}, {did: then, expanded: false, taken: true})
    })

  test(`${keys} in a dialog over the field leaves the editor behind it alone`, LIMIT, async (t) => {
    const {canvas} = await open(t)
    await act(async () => void canvas.editBlockObject!({type: 'chip', title: 'Chip', inline: true, fields: [{name: 'label', title: 'Label', type: 'string'}], value: {type: 'chip'}, error: null}))
    const input = await find<Box>('[role="dialog"] input')
    await type(input, 'New')
    for (const at of [input, await find('[role="dialog"] [aria-label="Close dialog"]')]) {
      await press(at, 'Enter', held)
      assert.equal(expanded(), false, at.tagName)
    }
  })

  test(`${keys} in the text, or on the toolbar, expands the editor and back, as before`, LIMIT, async (t) => {
    const {text} = await open(t)
    for (const at of [text, text.querySelector('p')!, await find('.body-expand'), await find('.body-tool')]) {
      for (const wanted of [true, false]) {
        assert.equal(await press(at, 'Enter', held), true)
        assert.equal(expanded(), wanted)
      }
    }
    assert.deepEqual(did, [])
  })
}
