import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window, type HTMLButtonElement as Button} from 'happy-dom'
import {act, createElement as h} from 'react'
import type {Block, Blocks, OpsResult} from './blocks.ts'

register('./tsx.hooks.mjs', import.meta.url)
const stub = (source: string) => ({url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true})
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/components/PortableDocEditor.tsx')) {
      if (specifier === './Toasts') return stub('export const toast = () => {}')
      if (specifier === '../lib/canvas-bundle') return stub('export const loadCanvas = async () => {}; export const canvasAtLeast = () => false')
      if (specifier === '../lib/blocks') return stub('export const {readBlocks, applyBlockOps} = globalThis.paperIO')
    }
    return next(specifier, context)
  },
})

const win = new Window({url: 'http://localhost/structure/paper;p'})
after(() => win.happyDOM.close())
const g = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globalThis)) g[name] = (win as unknown as Record<string, unknown>)[name]
}
Object.assign(g, {
  window: win, document: win.document, CustomEvent: win.CustomEvent, Event: win.Event, IS_REACT_ACT_ENVIRONMENT: true, BroadcastChannel: undefined,
  EventSource: class extends EventTarget { close() {} },
  fetch: async () => { throw new Error('no network in this test') },
})
Object.defineProperty(globalThis.navigator, 'onLine', {value: true, configurable: true})
const interval = globalThis.setInterval
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval

const a = {id: 'a', type: 'paragraph', text: 'A'}
const b = {id: 'b', type: 'paragraph', text: 'B'}
const version = (rev: number, blocks: Block[] = [a]) => ({rev, bpmlView: String(rev).repeat(64), blocks})
const saved = (rev: number): OpsResult => ({ok: true, rev, bpmlView: version(rev).bpmlView})
const refused = (rev: number): OpsResult => ({ok: false, status: 412, code: 'precondition_failed', message: 'Conflict', rev, actual: rev + 1})

// With a Core checkout, run the same cases through the shipped canvas and its
// real ProseMirror transactions. Standalone Studio CI has no Core assets.
class Canvas extends win.HTMLElement {
  blocks: Block[] = []
  draft?: Block[]
  pending?: Block[]
  inflight?: {seq: number; after: Block[]}
  seq = 0
  dirty = false
  setRemoteSelections() {}
  hasPendingChanges() { return !!this.inflight }
  identifyOpsRequest() {}
  recoverySnapshot() { return {blocks: this.draft ?? this.blocks} }
  applyServerBlocks(next: Block[]) { this.pending = next }
  applyServerBlocksIfIdle(next: Block[]) {
    if (this.inflight) return false
    this.resolveConflictWithServerBlocks(next)
    return true
  }
  resolveConflictWithServerBlocks(next: Block[]) {
    this.blocks = next
    this.draft = this.pending = this.inflight = undefined
  }
  acknowledgeOps(seq: number) {
    if (this.inflight?.seq !== seq) return
    this.blocks = this.inflight.after
    this.discardInflightOps(seq)
    if (!this.inflight && this.pending) this.resolveConflictWithServerBlocks(this.pending)
  }
  discardInflightOps(seq: number) {
    if (this.inflight?.seq !== seq) return
    this.inflight = undefined
    // canvas-ops.js releases queued typing synchronously before returning.
    if (this.dirty) {
      this.dirty = false
      this.resendPendingOps()
    }
  }
  type() {
    this.draft = (this.draft ?? this.blocks).map((block, i) => i === 0 ? {...block, text: 'x' + block.text} : block)
    if (this.inflight) this.dirty = true
    else this.resendPendingOps()
  }
  resendPendingOps() {
    if (this.inflight || !this.draft) return false
    const ops = this.draft.flatMap(({id, text}, i) => this.blocks[i]?.text === text ? [] : [{op: 'patch-block', id, patch: {text}}])
    if (!ops.length) return false
    const seq = ++this.seq
    this.inflight = {seq, after: this.draft}
    this.dispatchEvent(new win.CustomEvent('bp-canvas-ops', {detail: {ops, seq}}))
    return true
  }
}
if (process.env.BARKPARK_CANVAS_BUNDLE) await import(process.env.BARKPARK_CANVAS_BUNDLE)
else win.customElements.define('bp-paper-canvas', Canvas)

type Write = {ifRev: number; bpmlView?: string}
let read: () => Blocks
let write: (data: Write) => OpsResult
g.paperIO = {
  readBlocks: async () => read(),
  applyBlockOps: async ({data}: {data: Write}) => write(data),
}
const {keep, keptKey, readKept} = await import('./kept-words.ts')
const key = keptKey('-', null, 'paper', 'p')

async function mount(t: TestContext, snapshots: (Blocks | null)[], results: OpsResult[]) {
  const writes: Write[] = []
  let reads = 0
  read = () => {
    const snapshot = snapshots[reads++]
    if (!snapshot) throw new Error('echo unavailable')
    return snapshot
  }
  write = (data) => {
    writes.push(data)
    return results[writes.length - 1] ?? refused(data.ifRev)
  }
  const {PortableDocEditor} = await import('../components/PortableDocEditor.tsx')
  const {createRoot} = await import('react-dom/client')
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc}, history: createMemoryHistory({initialEntries: ['/']})})
  await router.load()
  const box = win.document.createElement('div')
  win.document.body.appendChild(box)
  const root = createRoot(box as unknown as Element)
  t.after(async () => {
    await act(async () => root.unmount())
    qc.clear()
    box.remove()
    localStorage.clear()
  })
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never,
    h(PortableDocEditor, {type: 'paper', id: 'p'}),
  ))))
  type CoreCanvas = InstanceType<typeof win.HTMLElement> & {
    flushPendingChanges(): void
    _editor: {commands: {insertContentAt(pos: number, text: string): void}}
  }
  const canvas = box.querySelector<Canvas | CoreCanvas>('bp-paper-canvas')!
  const type = () => {
    if (canvas instanceof Canvas) return canvas.type()
    canvas._editor.commands.insertContentAt(1, 'x')
    canvas.flushPendingChanges()
  }
  const edit = () => act(async () => type())
  const click = (selector: string) => act(async () => box.querySelector<Button>(selector)!.click())
  const remoteEdit = () => act(async () => {
    qc.setQueryData(['doc', 'p'], {_rev: 'remote'})
    await new Promise((done) => setTimeout(done, 0))
  })
  return {box, type, edit, writes, click, remoteEdit, reads: () => reads}
}

test('412 stops queued typing, Load keeps the draft, and another save leaves it on offer until discard', async (t) => {
  const {type, edit, box, writes, click} = await mount(t, [version(1), version(2), version(3)], [refused(1), saved(3)])
  await act(async () => { type(); type() })
  assert.ok(box.querySelector('[data-conflict]'))
  assert.doesNotMatch(box.textContent, /Re-apply/)
  await edit()
  assert.equal(writes.length, 1)
  assert.equal(readKept(key)?.blocks[0]?.text, 'xxxA')
  await click('[data-conflict] button')
  assert.ok(box.querySelector('[data-kept-words]'))
  await edit()
  assert.equal(writes[1]?.bpmlView, version(2).bpmlView)
  assert.equal(readKept(key)?.blocks[0]?.text, 'xxxA')
  assert.ok(box.querySelector('[data-kept-words]'))
  await click('[data-kept-words] button:last-child')
  assert.equal(readKept(key), null)
})

test('a second paper conflict keeps both drafts until each is explicitly discarded', async (t) => {
  const {edit, click, box} = await mount(t, [version(1), version(2, [b]), version(3)], [refused(1), refused(2)])
  await edit()
  await click('[data-conflict] button')
  await edit()
  await click('[data-conflict] button')
  assert.equal(readKept(key)?.blocks[0]?.text, 'xB')
  await click('[data-kept-words] button:last-child')
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
  assert.ok(box.querySelector('[data-kept-words]'))
  await click('[data-kept-words] button:last-child')
  assert.equal(readKept(key), null)
})

test('a failed 412 read leaves the card open and loading the server retries only the read', async (t) => {
  const {edit, box, writes, click} = await mount(t, [version(1), null, version(2)], [refused(1)])
  await edit()
  assert.ok(box.querySelector('[data-conflict]'))
  await click('[data-conflict] button')
  assert.equal(writes.length, 1)
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
  assert.ok(box.querySelector('[data-kept-words]'))
})

test('receipt proof rotates and a missing proof plus failed echo requires another read', async (t) => {
  const {edit, writes, reads} = await mount(t,
    [version(1), null, null, version(3, [{...a, text: 'xxA'}]), version(4)],
    [saved(2), {ok: true, rev: 3, bpmlView: null}, saved(4)])
  await edit()
  await edit()
  assert.equal(reads(), 3)
  await edit()
  assert.deepEqual(writes.map(({ifRev, bpmlView}) => [ifRev, bpmlView]), [1, 2, 3].map(n => [n, version(n).bpmlView]))
})

test('an offered draft survives an unrelated save and Put the words back uses its own fresh read', async (t) => {
  keep(key, {at: Date.now(), rev: 1, blocks: [b]})
  const {edit, click, writes} = await mount(t, [version(2), version(3), version(4), version(5, [b])], [saved(3), saved(5)])
  await edit()
  assert.equal(readKept(key)?.blocks[0]?.text, 'B')
  await click('[data-kept-words] button')
  await click('[data-kept-words] button')
  assert.equal(writes[1]?.ifRev, 4)
  assert.equal(writes[1]?.bpmlView, version(4).bpmlView)
  assert.equal(readKept(key), null)
})

for (const changed of [true, false]) {
  test(`Undo checks the fingerprint at the same revision (changed=${changed})`, async (t) => {
    const after = version(2, [a, b])
    const fresh = changed ? {...after, bpmlView: 'f'.repeat(64)} : after
    const {remoteEdit, click, writes} = await mount(t, [version(1), after, fresh, version(3)], [saved(3)])
    await remoteEdit()
    await click('[data-other-edit] button')
    assert.deepEqual(writes.map(({ifRev, bpmlView}) => [ifRev, bpmlView]), changed ? [] : [[2, after.bpmlView]])
  })
}
