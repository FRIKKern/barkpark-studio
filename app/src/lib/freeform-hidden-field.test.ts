import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {test} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import type {Block, BlockOp} from './blocks.ts'
import type {Doc, Schema} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
const stub = (source: string) => ({url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true})
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/components/PortableDocEditor.tsx')) {
      if (specifier === '../lib/canvas-bundle') return stub('export const loadCanvas = async () => {}; export const canvasAtLeast = () => false')
      if (specifier === '../lib/blocks') return stub('export const {readBlocks, applyBlockOps} = globalThis.freeformTestIO')
    }
    return next(specifier, context)
  },
})

test('a layout field becoming hidden closes Freeform and offers the unsaved words when it can reopen', async (t) => {
  const win = new Window({url: 'http://localhost/structure/article;a1'})
  t.after(() => win.happyDOM.close())
  const g = globalThis as Record<string, unknown>
  for (const name of Object.getOwnPropertyNames(win)) {
    if (!(name in globalThis)) g[name] = (win as unknown as Record<string, unknown>)[name]
  }
  Object.assign(g, {
    window: win,
    document: win.document,
    IS_REACT_ACT_ENVIRONMENT: true,
    BroadcastChannel: undefined,
    EventSource: class extends EventTarget { close() {} },
    fetch: async () => { throw new Error('no network in this test') },
  })
  const interval = globalThis.setInterval
  globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval

  const saved = {id: 'synth-f-summary-0', type: 'paragraph', fieldName: 'summary', text: 'Saved summary'}
  const typed = {...saved, text: 'Words typed just before Freeform closed'}
  let blocks: Block[] = [saved]
  const writes: BlockOp[][] = []
  g.freeformTestIO = {
    readBlocks: async () => ({rev: 'r1', blocks}),
    applyBlockOps: async ({data}: {data: {ops: BlockOp[]}}) => {
      writes.push(data.ops)
      blocks = [data.ops[0]!.block as Block]
      return {ok: true, rev: 'r1'}
    },
  }

  // The embedded element holds a live, debounced edit until disconnect tears down the editor.
  class Canvas extends win.HTMLElement {
    blocks: Block[] = []
    draft: Block[] | null = null
    setRemoteSelections() {}
    hasPendingChanges() { return this.draft !== null }
    recoverySnapshot() { return this.isConnected ? {blocks: this.draft ?? this.blocks} : null }
    disconnectedCallback() { this.draft = null }
    resolveConflictWithServerBlocks(next: Block[]) { this.blocks = next }
  }
  win.customElements.define('bp-paper-canvas', Canvas)

  const {DocumentPane} = await import('../components/DocumentPane.tsx')
  const {loadDocEditors} = await import('../components/DocEditors.tsx')
  const {docQuery, schemasQuery} = await import('./data.ts')
  const {keptKey, readKept} = await import('./kept-words.ts')
  const {meOf} = await import('./me-of.ts')
  const {meQuery} = await import('./session.ts')
  const {createRoot} = await import('react-dom/client')
  await loadDocEditors()

  const schema = {name: 'article', title: 'Article', layout: [{kind: 'field', name: 'summary'}], fields: [
    {name: 'summary', title: 'Summary', type: 'string', visibleWhen: {field: 'showSummary', operator: 'eq', value: true}},
    {name: 'showSummary', title: 'Show summary', type: 'boolean'},
  ]} satisfies Schema
  const id = 'a1'
  const doc: Doc = {_id: id, _publishedId: id, _type: schema.name, _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-07T00:00:00Z', blocks, summary: saved.text, showSummary: false}
  const query = docQuery(schema.name, id).queryKey
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(query, doc)
  qc.setQueryData(schemasQuery.queryKey, [schema])
  qc.setQueryData(meQuery.queryKey, meOf({mode: 'shared', cloud: false, editor: null, self: undefined, name: null, presenceName: null, editorKey: null}))
  qc.setQueryData(['schedule', id], {supported: false, schedule: null})
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: ['/structure/article;a1']})})
  await router.load()
  const box = win.document.createElement('div')
  win.document.body.appendChild(box)
  const root = createRoot(box as unknown as Element)
  try {
    const pane = {kind: 'doc', type: schema.name, id, view: 'freeform'} as const
    await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never,
      h(DocumentPane, {panes: [pane], index: 0, closeHref: '/structure/article', header: 'Article', closeIcon: null}),
    ))))
    const canvas = () => box.querySelector<Canvas>('bp-paper-canvas')
    const show = (showSummary: boolean) => act(async () => {
      const version: Doc = {...doc, showSummary}
      qc.setQueryData(query, version)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    assert.equal(canvas(), null, 'a hidden layout field keeps Freeform closed on open')
    await show(true)
    assert.ok(canvas(), 'the visible layout opens Freeform')
    canvas()!.draft = [typed]

    await show(false)
    assert.equal(canvas(), null, 'the layout field becoming hidden removes the canvas')
    assert.ok(box.querySelector('[id="showSummary"]'), 'the remaining Classic field is available')
    assert.equal(box.querySelector('[id="summary"]'), null, 'the hidden field is absent from Classic too')
    assert.deepEqual(writes, [], 'closing Freeform did not write the edit to the document')
    const key = keptKey('-', null, schema.name, id)
    assert.deepEqual(readKept(key)?.blocks, [typed], 'the live words were kept before the canvas disconnected')

    await show(true)
    assert.equal(canvas()?.blocks[0]?.text, saved.text, 'the reopened canvas starts from the saved document')
    const offer = box.querySelector('[data-kept-words]')
    assert.ok(offer, 'Freeform offers the kept words once the field is visible again')
    const putBack = offer.querySelector('button')!
    await act(async () => putBack.click())
    await act(async () => putBack.click())
    assert.equal(writes.length, 1)
    assert.equal(canvas()?.blocks[0]?.text, typed.text, 'confirming Put the words back restores the unsaved words')
    assert.equal(readKept(key), null, 'the recovered copy is cleared after restoration')
  } finally {
    await act(async () => root.unmount())
  }
})
