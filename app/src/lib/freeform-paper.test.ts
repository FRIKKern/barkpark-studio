import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window, type CustomEvent as CanvasEvent, type HTMLButtonElement as Button} from 'happy-dom'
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
  connectedCallback() {
    this.addEventListener('focusout', () => {
      if (!this.inflight && this.pending) this.resolveConflictWithServerBlocks(this.pending)
    })
  }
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
  typeAt(index: number, text: string) {
    this.draft = (this.draft ?? this.blocks).map((block, i) => i === index ? {...block, text: text + block.text} : block)
    if (this.inflight) this.dirty = true
    else this.resendPendingOps()
  }
  resendPendingOps() {
    if (this.inflight || !this.draft) return false
    const ops = this.draft.flatMap(({id, text, label}, i) => {
      const old = this.blocks[i]
      if (old?.text === text && old?.label === label) return []
      return [{op: 'patch-block', id, patch: old?.label !== label ? {label} : {text}}]
    })
    if (!ops.length) return false
    const conflictBlocks = this.pending && ops.some(({id}) => this.pending?.find((x) => x.id === id)?.text !== this.blocks.find((x) => x.id === id)?.text) ? this.pending : undefined
    const seq = ++this.seq
    this.inflight = {seq, after: this.draft}
    this.dispatchEvent(new win.CustomEvent('bp-canvas-ops', {detail: {ops, seq, conflictBlocks}}))
    return true
  }
}
if (process.env.BARKPARK_CANVAS_BUNDLE) await import(process.env.BARKPARK_CANVAS_BUNDLE)
else win.customElements.define('bp-paper-canvas', Canvas)

type Write = {ifRev: number; bpmlView: string}
let read: () => Blocks
let write: (data: Write) => OpsResult
g.paperIO = {
  readBlocks: async () => read(),
  applyBlockOps: async ({data}: {data: Write}) => write(data),
}
const {keep, keptKey, readKept} = await import('./kept-words.ts')
const key = keptKey('-', null, 'paper', 'p')

async function mount(t: TestContext, snapshots: (Blocks | null)[], results: OpsResult[]) {
  const writes: unknown[] = []
  let reads = 0
  read = () => {
    const snapshot = snapshots[reads++]
    if (!snapshot) throw new Error('echo unavailable')
    return snapshot
  }
  write = (data) => {
    writes.push([data.ifRev, data.bpmlView])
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
    recoverySnapshot(): {blocks: Block[]}
    undo(): boolean
    resolveConflictWithServerBlocks(next: Block[]): void
    flushPendingChanges(): void
    _editor: {
      state: {doc: {child(i: number): {nodeSize: number}}}
      commands: {insertContentAt(pos: number, text: string): void}
    }
  }
  const canvas = box.querySelector<Canvas | CoreCanvas>('bp-paper-canvas')!
  const type = (index = 0, text = 'x') => {
    if (canvas instanceof Canvas) return canvas.typeAt(index, text)
    const pos = index === 0 ? 1 : canvas._editor.state.doc.child(0).nodeSize + 1
    canvas._editor.commands.insertContentAt(pos, text)
    canvas.flushPendingChanges()
  }
  const edit = () => act(async () => type())
  const undo = () => act(async () => {
    if (canvas instanceof Canvas) {
      canvas.draft = canvas.blocks
      canvas.dispatchEvent(new win.CustomEvent('bp-canvas-history', {detail: {kind: 'undo'}}))
      canvas.resendPendingOps()
    } else {
      assert.ok(canvas.undo())
      canvas.flushPendingChanges()
    }
  })
  const conflict = () => box.querySelector('[data-conflict]')
  const reapply = () => act(async () => [...conflict()!.querySelectorAll('button')].find((button) => button.textContent.includes('Re-apply'))!.click())
  return {box, canvas, qc, type, edit, undo, writes, reads: () => reads, conflict, reapply}
}

test('paper saves rotate the proof and a 412 keeps the draft until explicit re-apply, even for an unchanged block', async (t) => {
  const {edit, writes, reads, conflict, canvas, reapply} = await mount(t,
    [version(1), null, null, version(3, [{...a, text: 'xxA'}]), version(4), version(5)],
    [saved(2), {ok: true, rev: 3}, refused(3), saved(5)])
  await edit()
  assert.equal(reads(), 2)
  await edit()
  assert.equal(reads(), 3, 'the receipt provided the second proof')
  await edit()
  assert.deepEqual(writes, [1, 2, 3].map((n) => [n, version(n).bpmlView]))
  assert.equal(reads(), 5, 'one recovery read before saving and one fresh read after the 412')
  assert.match(conflict()?.textContent ?? '', /Your unsaved edits are still on screen/)
  assert.equal(canvas.recoverySnapshot().blocks[0]?.text, 'xxxA')
  assert.equal(readKept(key)?.blocks[0]?.text, 'xxxA')
  await reapply()
  assert.deepEqual(writes[3], [4, version(4).bpmlView])
  assert.equal(conflict(), null)
  assert.equal(readKept(key), null)
})

test('a null receipt proof and a failed echo require another read before the next save', async (t) => {
  const {edit, writes, reads} = await mount(t,
    [version(1), null, version(2, [{...a, text: 'xA'}]), version(3)],
    [{ok: true, rev: 2, bpmlView: null}, saved(3)])
  await edit()
  await edit()
  assert.equal(reads(), 4)
  assert.deepEqual(writes, [[1, version(1).bpmlView], [2, version(2).bpmlView]])
})

test('discard emits queued typing inside the 412 handler and further typing waits for the author', async (t) => {
  const {type, edit, canvas, conflict, writes, reapply} = await mount(t,
    [version(1), version(2), version(3)], [refused(1), saved(3)])
  let emitted = 0
  canvas.addEventListener('bp-canvas-ops', () => emitted++)
  await act(async () => { type(); type() })
  assert.equal(emitted, 2, 'discard synchronously dispatched the dirty draft')
  assert.deepEqual(writes, [[1, version(1).bpmlView]])
  await edit()
  assert.ok(conflict())
  assert.equal(writes.length, 1)
  assert.equal(readKept(key)?.blocks[0]?.text, 'xxxA')
  await reapply()
  assert.deepEqual(writes[1], [2, version(2).bpmlView])
  assert.equal(conflict(), null)
})

test('Re-apply after undoing A takes the other writer’s B before using their proof', async (t) => {
  const other = version(2, [a, {...b, text: 'other B'}])
  const {edit, undo, conflict, reapply, canvas, writes, type} = await mount(t,
    [version(1, [a, b]), other, version(3, [a, {...b, text: 'xother B'}])], [refused(1), saved(3)])
  await edit()
  assert.ok(conflict())
  await undo()
  assert.equal(canvas.recoverySnapshot().blocks[0]?.text, 'A')
  await reapply()
  assert.equal(writes.length, 1, 'there was nothing to re-apply')
  assert.equal(conflict(), null)
  assert.equal(canvas.recoverySnapshot().blocks[1]?.text, 'other B')
  assert.equal(readKept(key), null)
  await act(async () => type(1))
  assert.deepEqual(writes[1], [2, other.bpmlView])
})

for (const receipt of [saved(3), {ok: true, rev: 3} as const]) {
  test(`a failed Re-apply echo cannot authorize an unseen change to B (${'bpmlView' in receipt ? 'with' : 'without'} receipt proof)`, async (t) => {
    const changed = {...b, text: 'other B'}
    const {edit, reapply, conflict, type, writes, canvas} = await mount(t,
      [version(1, [a, b]), version(2, [a, changed]), null, version(3, [{...a, text: 'xA'}, changed])],
      [refused(1), receipt])
    await edit()
    await reapply()
    assert.deepEqual(writes[1], [2, version(2).bpmlView])
    assert.equal(canvas.recoverySnapshot().blocks[1]?.text, 'B')
    await act(async () => type(1))
    assert.equal(writes.length, 2, 'editing the unseen block needs a new decision')
    assert.ok(conflict())
    assert.equal(readKept(key)?.blocks[1]?.text, 'xB')
  })
}

for (const online of [true, false]) {
  test(`a failed 412 refresh (${online ? 'online' : 'offline'}) resumes saving once content matches`, async (t) => {
    const matched = version(2, [{...a, text: 'xA'}])
    const {edit, box, writes, reads} = await mount(t,
      [version(1), null, matched, version(3, [{...a, text: 'xxA'}])], [refused(1), saved(3)])
    t.mock.timers.enable({apis: ['setInterval']})
    Object.defineProperty(navigator, 'onLine', {value: online})
    try {
      await edit()
      assert.match(box.textContent, /Conflict, and the server copy could not be fetched/)
    } finally {
      Object.defineProperty(navigator, 'onLine', {value: true})
    }
    await act(async () => t.mock.timers.tick(700))
    assert.equal(reads(), 3)
    assert.equal(box.querySelector('.pd-status')?.textContent, 'Saved')
    assert.equal(readKept(key), null)
    await edit()
    assert.deepEqual(writes, [[1, version(1).bpmlView], [2, matched.bpmlView]])
    assert.equal(box.querySelector('.pd-status')?.textContent, 'Saved')
  })
}

test('D16 keeps a refused label-only action edit after the conflict read fails', async (t) => {
  const action = {id: 'bare', type: 'action', label: 'Go'}
  const {canvas, box, writes, reads} = await mount(t, [version(1, [action]), null, version(2, [action])], [refused(1)])
  t.mock.timers.enable({apis: ['setInterval']})
  await act(async () => {
    if (canvas instanceof Canvas) {
      canvas.draft = [{...action, label: 'Go now'}]
      canvas.resendPendingOps()
    } else {
      const label = canvas.querySelector('[data-test-id="paper-action-label"]')!
      label.textContent = 'Go now'
      label.dispatchEvent(new win.Event('input', {bubbles: true}))
      canvas.flushPendingChanges()
    }
  })
  assert.equal(writes.length, 1)
  assert.equal(readKept(key)?.blocks[0]?.label, 'Go now')
  await act(async () => t.mock.timers.tick(700))
  assert.equal(reads(), 3)
  assert.equal(canvas.recoverySnapshot().blocks[0]?.label, 'Go now')
  assert.equal(readKept(key)?.blocks[0]?.label, 'Go now')
  assert.equal(box.querySelector('.pd-status')?.textContent, 'Not saved')
})

test('blur while the conflict is open cannot flush the deferred echo over the refused B', async (t) => {
  const remote = version(3, [{...a, text: 'xA'}, {...b, text: 'other B'}])
  const {type, canvas, conflict, reapply, writes} = await mount(t,
    [version(1, [a, b]), remote, remote, version(4, [{...a, text: 'xA'}, {...b, text: 'xB'}])],
    [{ok: true, rev: 2}, saved(4)])
  const editor = canvas.querySelector<InstanceType<typeof win.HTMLElement>>('.ProseMirror') ?? canvas
  await act(async () => { editor.focus(); type(); type(1) })
  assert.ok(conflict())
  assert.equal(readKept(key)?.blocks[1]?.text, 'xB')
  await act(async () => {
    editor.blur()
    await new Promise((done) => setTimeout(done, 10))
  })
  assert.equal(canvas.recoverySnapshot().blocks[1]?.text, 'xB')
  assert.equal(readKept(key)?.blocks[1]?.text, 'xB')
  await reapply()
  assert.deepEqual(writes[1], [3, remote.bpmlView])
  assert.equal(readKept(key), null)
})

test('an empty Re-apply diff without an Undo event keeps the recovery copy and the card', async (t) => {
  const {canvas, edit, reapply, writes, conflict} = await mount(t, [version(1), version(2)], [refused(1)])
  await edit()
  // A programmatic update can remove the diff without an author decision.
  await act(async () => canvas.resolveConflictWithServerBlocks([a]))
  await reapply()
  assert.equal(writes.length, 1)
  assert.ok(conflict())
  win.dispatchEvent(new win.Event('pagehide'))
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
})

test('a deferred sibling change cannot flush over a separate 412 on blur', async (t) => {
  const remote = version(3, [{...a, text: 'xA'}, {...b, text: 'other B'}])
  const {type, canvas, conflict, writes} = await mount(t,
    [version(1, [a, b]), remote, remote], [saved(2), refused(2)])
  const editor = canvas.querySelector<InstanceType<typeof win.HTMLElement>>('.ProseMirror') ?? canvas
  await act(async () => { editor.focus(); type(); type() })
  assert.equal(writes.length, 2)
  assert.ok(conflict())
  await act(async () => {
    editor.blur()
    await new Promise((done) => setTimeout(done, 10))
  })
  assert.equal(canvas.recoverySnapshot().blocks[0]?.text, 'xxA')
  assert.equal(readKept(key)?.blocks[0]?.text, 'xxA')
})

test('a deferred echo changing B cannot authorize the queued edit to B after A saves', async (t) => {
  const remote = version(3, [{...a, text: 'xA'}, {...b, text: 'other B'}])
  const {type, canvas, writes, conflict, reapply} = await mount(t,
    [version(1, [a, b]), remote, remote, version(4)], [{ok: true, rev: 2}, saved(4)])
  let overlap = false
  canvas.addEventListener('bp-canvas-ops', (event) => {
    if ((event as CanvasEvent).detail.conflictBlocks) overlap = true
  })
  await act(async () => { type(); type(1) })
  assert.ok(overlap, 'the canvas flagged the queued change to B')
  assert.deepEqual(writes, [[1, version(1).bpmlView]])
  assert.ok(conflict())
  assert.equal(readKept(key)?.blocks[1]?.text, 'xB')
  await reapply()
  assert.deepEqual(writes[1], [3, version(3).bpmlView])
})

for (const action of ['Undo', 'recovery']) {
  test(`a failed refresh after ${action} requires a new read before saving more typing`, async (t) => {
    const other = version(2, [a, b])
    if (action === 'recovery') keep(key, {at: Date.now(), rev: 1, blocks: [a]})
    const {box, qc, edit, writes, reads, conflict, reapply} = await mount(t,
      [...(action === 'Undo' ? [version(1)] : []), other, other, null, version(3), version(4)], [saved(3), saved(4)])
    if (action === 'Undo') {
      await act(async () => {
        qc.setQueryData(['doc', 'p'], {_rev: 'remote'})
        await new Promise((done) => setTimeout(done, 0))
      })
      await act(async () => box.querySelector<Button>('[data-other-edit] button')!.click())
    } else {
      const button = box.querySelector<Button>('[data-kept-words] button')!
      await act(async () => button.click())
      await act(async () => button.click())
    }
    assert.deepEqual(writes, [[2, version(2).bpmlView]])
    const before = reads()
    await edit()
    assert.equal(reads(), before + 1)
    assert.equal(writes.length, 1, 'the canvas still shows the pre-restore version')
    assert.ok(conflict())
    await reapply()
    assert.deepEqual(writes[1], [3, version(3).bpmlView])
  })
}
