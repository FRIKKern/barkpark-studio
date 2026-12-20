import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {test} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import type {Block, Blocks} from './blocks.ts'

register('./tsx.hooks.mjs', import.meta.url)
const stub = (source: string) => ({url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true})
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/components/PortableDocEditor.tsx')) {
      if (specifier === '../lib/canvas-bundle') return stub('export const loadCanvas = async () => {}; export const canvasAtLeast = () => false')
      if (specifier === '../lib/blocks') return stub('export const {readBlocks, applyBlockOps} = globalThis.paperIO')
    }
    return next(specifier, context)
  },
})

test('paper saves rotate the proof and a 412 keeps the draft until explicit re-apply, even for an unchanged block', async (t) => {
  const win = new Window({url: 'http://localhost/structure/paper;p'})
  t.after(() => win.happyDOM.close())
  const g = globalThis as Record<string, unknown>
  for (const name of Object.getOwnPropertyNames(win)) {
    if (!(name in globalThis)) g[name] = (win as unknown as Record<string, unknown>)[name]
  }
  Object.assign(g, {
    window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true, BroadcastChannel: undefined,
    EventSource: class extends EventTarget { close() {} },
    fetch: async () => { throw new Error('no network in this test') },
  })
  const interval = globalThis.setInterval
  globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval

  const block = {id: 'a', type: 'paragraph', text: 'original'}
  const draft = {...block, text: 'my words'}
  const version = (rev: number): Blocks => ({rev, bpmlView: String(rev).repeat(64), blocks: [block]})
  const writes: unknown[] = []
  // Both echoes fail. The first receipt suffices, the second must be refreshed before writing.
  const snapshots = [version(1), null, null, version(3), version(4), version(5)]
  let reads = 0
  g.paperIO = {
    readBlocks: async () => {
      const snapshot = snapshots[reads++]
      if (!snapshot) throw new Error('echo unavailable')
      return snapshot
    },
    applyBlockOps: async ({data}: {data: {ifRev: number; bpmlView: string}}) => {
      writes.push([data.ifRev, data.bpmlView])
      if (writes.length === 1) return {ok: true, rev: 2, bpmlView: version(2).bpmlView}
      if (writes.length === 2) return {ok: true, rev: 3} // old server
      if (writes.length === 3) return {ok: false, status: 412, code: 'precondition_failed', rev: 3, actual: 4}
      return {ok: true, rev: 5, bpmlView: version(5).bpmlView}
    },
  }
  class Canvas extends win.HTMLElement {
    blocks: Block[] = []
    seq = 0
    setRemoteSelections() {}
    hasPendingChanges() { return false }
    identifyOpsRequest() {}
    acknowledgeOps() {}
    discardInflightOps() {}
    recoverySnapshot() { return {blocks: this.blocks} }
    applyServerBlocks(next: Block[]) { this.blocks = next }
    resolveConflictWithServerBlocks(next: Block[]) { this.blocks = next }
    resendPendingOps() {
      const ops = [{op: 'replace-block', id: block.id, block: draft}]
      this.blocks = [draft]
      this.dispatchEvent(new win.CustomEvent('bp-canvas-ops', {detail: {ops, seq: ++this.seq}}))
      return true
    }
  }
  win.customElements.define('bp-paper-canvas', Canvas)
  const {PortableDocEditor} = await import('../components/PortableDocEditor.tsx')
  const {keptKey, readKept} = await import('./kept-words.ts')
  const {createRoot} = await import('react-dom/client')
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc}, history: createMemoryHistory({initialEntries: ['/']})})
  await router.load()
  const box = win.document.createElement('div')
  win.document.body.appendChild(box)
  const root = createRoot(box as unknown as Element)
  try {
    await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never,
      h(PortableDocEditor, {type: 'paper', id: 'p'}),
    ))))
    const canvas = box.querySelector<Canvas>('bp-paper-canvas')!
    const edit = () => act(async () => { canvas.resendPendingOps() })
    await edit()
    assert.equal(reads, 2)
    await edit()
    assert.equal(reads, 3, 'the receipt provided the second proof')
    await edit()
    assert.deepEqual(writes, [1, 2, 3].map((n) => [n, version(n).bpmlView]))
    assert.equal(reads, 5, 'one recovery read before saving and one fresh read after the 412')
    const conflict = box.querySelector('[data-conflict]')
    assert.match(conflict?.textContent ?? '', /Your unsaved edits are still on screen/)
    assert.deepEqual(canvas.blocks, [draft])
    const key = keptKey('-', null, 'paper', 'p')
    assert.deepEqual(readKept(key)?.blocks, [draft])
    const mine = [...conflict!.querySelectorAll('button')].find((b) => b.textContent.includes('Re-apply'))!
    await act(async () => mine.click())
    assert.deepEqual(writes[3], [4, version(4).bpmlView])
    assert.equal(box.querySelector('[data-conflict]'), null)
    assert.equal(readKept(key), null)
  } finally {
    await act(async () => root.unmount())
    qc.clear()
  }
})
