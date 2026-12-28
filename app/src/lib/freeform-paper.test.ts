import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window, type HTMLButtonElement as Button, type HTMLTextAreaElement as TextArea} from 'happy-dom'
import {act, createElement as h, useState} from 'react'
import type {Block, BlockOp, Blocks, OpsResult} from './blocks.ts'
import type {Field} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
const stub = (source: string) => ({url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true})
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/components/PortableDocEditor.tsx')) {
      if (specifier === './Toasts') return stub('export const toast = (notice) => globalThis.paperToast?.(notice)')
      if (specifier === '../lib/canvas-bundle') return stub('export const loadCanvas = async () => {}; export const canvasAtLeast = () => false')
      if (specifier === '../lib/paper-masters') return stub(`
        export const mastersQuery = () => ({queryKey: ['masters'], queryFn: () => []})
        export const insertMaster = ({data}) => globalThis.insertMaster(data)
        export const pinMaster = insertMaster, detachMaster = insertMaster, saveMaster = insertMaster
      `)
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
const code = {id: 'code', type: 'code', value: 'old code', lang: 'text'}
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
  timer?: ReturnType<typeof setTimeout>
  setRemoteSelections() {}
  hasPendingChanges() { return !!this.inflight || !!this.timer }
  flushPendingChanges() {
    this.querySelectorAll('[data-bp-type]').forEach((node) => node.dispatchEvent(new win.CustomEvent('bp-flush-node')))
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = undefined
    if (this.inflight) this.dirty = true
    else this.resendPendingOps()
  }
  identifyOpsRequest() {}
  recoverySnapshot() { return {blocks: this.draft ?? this.blocks} }
  applyServerBlocks(next: Block[], echo?: {mode: string}) {
    if (echo?.mode !== 'own-stale') this.pending = next
  }
  applyServerBlocksIfIdle(next: Block[]) {
    if (this.hasPendingChanges() || this.querySelector('textarea:focus')) return false
    this.resolveConflictWithServerBlocks(next)
    return true
  }
  resolveConflictWithServerBlocks(next: Block[]) {
    clearTimeout(this.timer)
    this.timer = undefined
    this.blocks = next
    if (!next.some((block) => block.type === 'code')) this.querySelector('pre')?.remove()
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
  type(debounce = false, index = 0) {
    this.draft = (this.draft ?? this.blocks).map((block, i) => i === index ? {...block, text: 'x' + block.text} : block)
    if (debounce) this.timer = setTimeout(() => this.flushPendingChanges(), 300)
    else if (this.inflight) this.dirty = true
    else this.resendPendingOps()
  }
  resendPendingOps() {
    if (this.inflight || !this.draft) return false
    const ops = this.draft.flatMap<BlockOp>((block, i) => {
      if (!this.blocks[i]) return [{op: 'insert-after', afterId: this.blocks[i - 1]?.id, block}]
      if (JSON.stringify(this.blocks[i]) === JSON.stringify(block)) return []
      return [{op: 'patch-block', id: block.id, patch: block.type === 'code' ? {value: block.value} : {text: block.text}}]
    })
    if (!ops.length) return false
    const seq = ++this.seq
    this.inflight = {seq, after: this.draft}
    this.dispatchEvent(new win.CustomEvent('bp-canvas-ops', {detail: {ops, seq}}))
    return true
  }
}
if (process.env.BARKPARK_CANVAS_BUNDLE) await import(process.env.BARKPARK_CANVAS_BUNDLE)
else win.customElements.define('bp-paper-canvas', Canvas)

type Write = {paperId?: string; ifRev: number; bpmlView?: string; ops: BlockOp[]}
let read: () => Blocks | Promise<Blocks>
let write: (data: Write) => OpsResult
g.paperIO = {
  readBlocks: async () => read(),
  applyBlockOps: async ({data}: {data: Write}) => write(data),
}
const {keep, keptKey, readKept} = await import('./kept-words.ts')
const key = keptKey('-', null, 'paper', 'p')

async function renderEditor(t: TestContext, content: React.ReactElement) {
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
    content,
  ))))
  return {box, root, qc}
}

async function mount(t: TestContext, snapshots: (Blocks | Promise<Blocks> | null)[], results: OpsResult[], target: {type: string; field?: string; labels?: Record<string, string>; deferForWake?: (retry: () => void) => boolean} = {type: 'paper'}) {
  const writes: Write[] = []
  let reads = 0
  read = () => {
    const snapshot = snapshots[reads++]
    if (!snapshot) throw new Error('echo unavailable')
    return target.type === 'paper' && !target.field ? Promise.resolve(snapshot).then((row) => ({paperId: 'p', ...row})) : snapshot
  }
  write = (data) => {
    writes.push(data)
    return results[writes.length - 1] ?? refused(data.ifRev)
  }
  const {PortableDocEditor} = await import('../components/PortableDocEditor.tsx')
  const {box, root, qc} = await renderEditor(t, h(PortableDocEditor, {...target, id: 'p'}))
  type CoreCanvas = InstanceType<typeof win.HTMLElement> & {
    flushPendingChanges(): void
    hasPendingChanges(): boolean
    applyServerBlocks(next: Block[]): void
    recoverySnapshot(): {blocks: Block[]}
    _editor: {view: {dom: HTMLElement}; commands: {insertContentAt(pos: number, content: string | object): void}}
  }
  const canvas = box.querySelector<Canvas | CoreCanvas>('bp-paper-canvas')!
  const codeArea = () => {
    if (canvas instanceof Canvas) {
      const node = win.document.createElement('pre')
      node.setAttribute('data-bp-type', 'code')
      const area = win.document.createElement('textarea')
      area.value = code.value
      node.appendChild(area)
      canvas.appendChild(node)
      let dirty = false
      area.addEventListener('input', () => { dirty = true })
      node.addEventListener('bp-flush-node', () => {
        if (!dirty) return
        dirty = false
        canvas.draft = canvas.recoverySnapshot().blocks.map((block) => block.id === code.id ? {...block, value: area.value} : block)
        canvas.timer = setTimeout(() => canvas.flushPendingChanges(), 300)
      })
    }
    return canvas.querySelector('textarea')!
  }
  const type = (debounce = false) => {
    if (canvas instanceof Canvas) return canvas.type(debounce)
    canvas._editor.commands.insertContentAt(1, 'x')
    if (!debounce) canvas.flushPendingChanges()
  }
  const edit = () => act(async () => type())
  const reconnect = () => act(async () => { win.dispatchEvent(new win.Event('online')) })
  const click = (selector: string) => act(async () => box.querySelector<Button>(selector)!.click())
  const remoteEdit = () => act(async () => {
    qc.setQueryData(['doc', 'p'], {_rev: 'remote'})
    await new Promise((done) => setTimeout(done, 0))
  })
  const defer = (blocks: Block[]) => {
    if (!(canvas instanceof Canvas)) canvas._editor.view.dom.focus()
    canvas.applyServerBlocks(blocks)
  }
  const blur = () => act(async () => {
    if (canvas instanceof Canvas) canvas.resolveConflictWithServerBlocks(canvas.pending!)
    else canvas._editor.view.dom.blur()
    await new Promise((done) => setTimeout(done, 10))
  })
  const unmount = () => act(async () => root.unmount())
  return {box, qc, canvas, codeArea, type, edit, defer, blur, writes, click, remoteEdit, reconnect, unmount, reads: () => reads}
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
  assert.equal(readKept(key)?.blocks[0]?.text, 'xxA', 'the original refusal is still offered')
  await click('[data-kept-words] button:last-child')
  assert.equal(readKept(key), null)
})

test('Load captures typing still inside the 300 ms debounce after a 412', async (t) => {
  const {edit, type, canvas, click, writes} = await mount(t, [version(1), version(2, [b])], [refused(1)])
  await edit()
  await act(async () => type(true))
  assert.ok(canvas.hasPendingChanges())
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
  await click('[data-conflict] button')
  assert.equal(writes.length, 1)
  assert.equal(readKept(key)?.blocks[0]?.text, 'xxA')
})

test('typing after blur releases a deferred server render preserves the refused words too', async (t) => {
  const {type, edit, defer, blur, canvas, click} = await mount(t, [version(1), version(2, [b])], [refused(1)])
  await act(async () => { type(); defer([b]) })
  assert.equal(canvas.recoverySnapshot().blocks[0]?.text, 'xA')
  await blur()
  assert.equal(canvas.recoverySnapshot().blocks[0]?.text, 'B')
  await edit()
  await click('[data-conflict] button')
  assert.equal(readKept(key)?.blocks[0]?.text, 'xB')
  await click('[data-kept-words] button:last-child')
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
})

test('a later 422 keeps the new words as well as an existing offer', async (t) => {
  keep(key, {at: 1, rev: 1, blocks: [b]})
  const {edit, click} = await mount(t, [version(2), version(2)], [{ok: false, status: 422, rev: 2, message: 'Invalid'}])
  await edit()
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
  await click('.pd-conflict button:last-child')
  assert.equal(readKept(key)?.blocks[0]?.text, 'B')
})

test('an offline failure keeps the new draft despite an earlier offer', async (t) => {
  keep(key, {at: 1, rev: 1, blocks: [b]})
  const {edit} = await mount(t, [version(2)], [])
  write = () => { throw new TypeError('Failed to fetch') }
  await edit()
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
})

function fillStorage(t: TestContext) {
  const storage = localStorage
  const full = Object.create(storage, {setItem: {value: () => { throw new Error('full') }}})
  Object.defineProperty(globalThis, 'localStorage', {value: full, configurable: true})
  t.after(() => { Object.defineProperty(globalThis, 'localStorage', {value: storage, configurable: true}) })
}

test('full storage leaves the earlier offer intact and does not report the later refusal as stored', async (t) => {
  keep(key, {at: 1, rev: 1, blocks: [b]})
  const {edit, click, box} = await mount(t, [version(2), version(3)], [refused(2)])
  fillStorage(t)
  await edit()
  assert.doesNotMatch(box.querySelector('[data-conflict]')!.textContent, /kept on this computer/)
  assert.equal(readKept(key)?.blocks[0]?.text, 'B')
  await click('[data-conflict] button')
  assert.match(box.textContent, /not saved to this browser/i)
  assert.doesNotMatch(box.textContent, /kept in this browser/)
  await click('[data-kept-words] button:last-child')
  assert.doesNotMatch(box.textContent, /not saved to this browser/i)
  assert.ok(box.querySelector('[data-kept-words]'))
  assert.equal(readKept(key)?.blocks[0]?.text, 'B')
})

test('an open callout guards its changes until close or unmount', async (t) => {
  const {hasUnsaved} = await import('./edits.ts')
  const {canvas, unmount} = await mount(t, [version(1)], [])
  const request = {type: 'callout', title: 'Callout', inline: false, error: null, fields: [{name: 'text', title: 'Text', type: 'text'}], value: {type: 'callout', text: 'Old'}}
  const {editBlockObject} = canvas as typeof canvas & {editBlockObject: (r: typeof request) => Promise<unknown>}
  const answers: unknown[] = []
  const guarded = () => [hasUnsaved(), !win.dispatchEvent(new win.Event('beforeunload', {cancelable: true}))]
  const open = () => act(async () => { void editBlockObject(request).then((v) => answers.push(v)) })
  const type = (text: string) => act(async () => {
    const box = win.document.querySelector<TextArea>('[data-block-object] textarea')!
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')!.set!.call(box, text)
    box.dispatchEvent(new win.Event('input', {bubbles: true}))
  })
  await open()
  assert.deepEqual(guarded(), [false, false])
  await type('New')
  assert.deepEqual(guarded(), [true, true])
  await type('Old')
  assert.deepEqual(guarded(), [false, false])
  await type('New')
  await act(async () => win.document.querySelector<Button>('[data-block-object] button[aria-label="Close dialog"]')!.click())
  assert.deepEqual(answers, [{type: 'callout', text: 'New'}])
  assert.deepEqual(guarded(), [false, false])
  await open()
  await type('Another')
  assert.deepEqual(guarded(), [true, true])
  await unmount()
  assert.deepEqual(guarded(), [false, false])
})

test('a memory-only draft survives closing the pane and keeps the tab unload guard active', async (t) => {
  const {hasUnsaved} = await import('./edits.ts')
  const first = await mount(t, [version(1), version(2)], [refused(1)])
  fillStorage(t)
  await first.edit()
  await first.click('[data-conflict] button')
  await first.unmount()
  assert.equal(hasUnsaved(), true)
  const second = await mount(t, [version(2)], [])
  assert.ok(second.box.querySelector('[data-memory-only]'))
  await second.click('[data-kept-words] button:last-child')
  assert.equal(hasUnsaved(), false)
})

test('discarding a stale offer in one tab cannot delete the other tab’s refusal', async (t) => {
  keep(key, {at: 1, rev: 1, blocks: [b]})
  const first = await mount(t, [version(2)], [])
  const second = await mount(t, [version(2), version(3)], [refused(2)])
  await second.edit()
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
  await first.click('[data-kept-words] button:last-child')
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
  assert.ok(first.box.querySelector('[data-kept-words]'))
})

test('unmount keeps an unsent debounced edit even when a draft is already offered', async (t) => {
  keep(key, {at: 1, rev: 1, blocks: [b]})
  const {type, unmount, writes} = await mount(t, [version(2)], [])
  await act(async () => type(true))
  await unmount()
  assert.equal(writes.length, 0)
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
})

test('Put the words back stops when a pending save returns 412 while it waits', async (t) => {
  keep(key, {at: 1, rev: 1, blocks: [b]})
  const {type, box, click, writes} = await mount(t, [version(2), version(3), version(3), version(4)], [refused(2), saved(4)])
  await click('[data-kept-words] button')
  await act(async () => {
    type()
    box.querySelector<Button>('[data-kept-words] button')!.click()
    await new Promise((done) => setTimeout(done, 160))
  })
  assert.equal(writes.length, 1)
  assert.ok(box.querySelector('[data-conflict]'))
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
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

test('a draft save keeps its row through a receipt and a failed echo', async (t) => {
  const first = {...version(1), paperId: 'drafts.p'}
  const {edit, writes} = await mount(t, [first, null, null], [saved(2), saved(3)])
  await edit()
  await edit()
  assert.deepEqual(writes.map(({paperId, ifRev}) => [paperId, ifRev]), [['drafts.p', 1], ['drafts.p', 2]])
})

test('master insertion targets the same draft as the canvas', async (t) => {
  const first = {...version(1), paperId: 'drafts.p'}
  const {canvas} = await mount(t, [first, first], [])
  const insert = t.mock.fn(async (_data: {slug: string}) => ({ok: true}))
  g.insertMaster = insert
  t.after(() => { delete g.insertMaster })
  await act(async () => {
    canvas.dispatchEvent(new win.CustomEvent('bp-master-insert', {detail: {master_id: 'm', after_id: 'a'}}))
  })
  assert.equal(insert.mock.calls[0]?.arguments[0]?.slug, 'drafts.p')
})

test('the pane and canvas must agree on the paper row before a write', async (t) => {
  const {edit, writes, box, qc} = await mount(t, [version(1)], [saved(2)])
  qc.setQueryData(['doc', 'p'], {_id: 'drafts.p'})
  await edit()
  assert.equal(writes.length, 0)
  assert.match(box.textContent, /paper.*reload/i)
})

test('a paper echo from the other twin stops further edits with a clear warning', async (t) => {
  const first = {...version(1), paperId: 'drafts.p'}
  const {edit, writes, box} = await mount(t, [first, {...version(2, [b]), paperId: 'p'}], [saved(2)])
  await edit()
  assert.match(box.textContent, /paper.*reload/i)
  await edit()
  assert.equal(writes.length, 1)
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

async function expectKeptRefusal(t: TestContext, editor: Awaited<ReturnType<typeof mount>>) {
  const {box, click, writes} = editor
  const before = readKept(key)
  const notice = t.mock.fn((_notice: {tone: string}) => {})
  g.paperToast = notice
  t.after(() => { delete g.paperToast })
  const sent = writes.length
  await click('[data-kept-words] button')
  await click('[data-kept-words] button')
  assert.equal(writes.length, sent)
  assert.deepEqual(readKept(key), before)
  assert.ok(box.querySelector('[data-kept-words]'))
  assert.equal(notice.mock.calls.at(-1)?.arguments[0]?.tone, 'critical')
}

test('Put back cannot publish a refused draft after Load selects the published twin', async (t) => {
  const draft = {...version(1), paperId: 'drafts.p'}
  const published = version(1, [b])
  const editor = await mount(t, [draft, published, published, published], [refused(1), saved(2)])
  await editor.edit()
  await editor.click('[data-conflict] button')
  await expectKeptRefusal(t, editor)
  assert.equal(readKept(key)?.paperId, 'drafts.p')
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
})

test('a missing retained title cannot turn zero operations into a successful Put back', async (t) => {
  const title = {id: 'title', role: 'title', type: 'heading', text: 'Unpublished title'}
  keep(key, {at: 1, rev: 1, paperId: 'p', blocks: [title, a]})
  const editor = await mount(t, [version(2), version(2), version(2)], [])
  await expectKeptRefusal(t, editor)
})

test('Put back clears an exact same-row match without writing', async (t) => {
  keep(key, {at: 1, rev: 1, paperId: 'p', blocks: [a]})
  const {click, writes, box} = await mount(t, [version(2), version(2)], [])
  await click('[data-kept-words] button')
  await click('[data-kept-words] button')
  assert.equal(writes.length, 0)
  assert.equal(readKept(key), null)
  assert.equal(box.querySelector('[data-kept-words]'), null)
})

test('legacy words stay selectable after Put back is refused and after reopening', async (t) => {
  const blocks = [
    {id: 'title', type: 'heading', role: 'title', text: 'Private heading'},
    {id: 'p', type: 'paragraph', content: [{type: 'text', value: 'Kept '}, {type: 'strong', children: [{type: 'text', value: 'words'}]}]},
    {id: 'button', type: 'action', label: 'Go now'},
    code,
  ]
  keep(key, {at: 1, rev: 1, blocks})
  const checkPreview = ({box}: Awaited<ReturnType<typeof mount>>) => {
    const preview = box.querySelector<TextArea>('[data-kept-words] textarea')
    assert.ok(preview, 'the offer shows the retained text')
    assert.equal(preview.readOnly, true)
    assert.equal(preview.disabled, false)
    assert.match(preview.closest('label')?.textContent ?? '', /select.*copy/i)
    preview.focus()
    preview.select()
    assert.equal(preview.value.slice(preview.selectionStart, preview.selectionEnd), 'Private heading\nKept words\nGo now\nold code')
  }
  const editor = await mount(t, [version(2), version(2), version(3, [b])], [saved(3)])
  await expectKeptRefusal(t, editor)
  checkPreview(editor)
  await editor.unmount()
  checkPreview(await mount(t, [version(2)], []))
  assert.deepEqual(readKept(key)?.blocks, blocks)
})

test('an offered draft survives an unrelated save and Put the words back uses its own fresh read', async (t) => {
  keep(key, {at: Date.now(), rev: 1, paperId: 'p', blocks: [b]})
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

function delayedRead() {
  let release!: (value: Blocks) => void
  const promise = new Promise<Blocks>((resolve) => { release = resolve })
  return {promise, release: (value: Blocks) => act(async () => release(value))}
}

test('offline → reconnect → 412 → Load releases both live updates and Put the words back', async (t) => {
  const remote = version(3, [b])
  const {edit, reconnect, click, box, remoteEdit, writes} = await mount(t,
    [version(1), version(2), remote, remote, version(4)], [refused(1), saved(4)])
  const send = write
  write = () => { throw new TypeError('Failed to fetch') }
  await edit()
  write = send
  await reconnect()
  assert.ok(box.querySelector('[data-conflict]'))
  await click('[data-conflict] button')
  await remoteEdit()
  assert.ok(box.querySelector('[data-other-edit]'), 'live updates resume after Load')
  await click('[data-kept-words] button')
  await click('[data-kept-words] button')
  assert.equal(writes.length, 2)
  assert.equal(readKept(key), null)
})

for (const action of ['Put back', 'Undo']) {
  test(action + ' saves typing still in debounce when the final read lands', async (t) => {
    const last = delayedRead()
    const remote = version(2, [a, b])
    const undo = action === 'Undo'
    if (!undo) keep(key, {at: 1, rev: 1, paperId: 'p', blocks: [b]})
    const {type, click, remoteEdit, reads, canvas} = await mount(t,
      undo ? [version(1), remote, remote, last.promise] : [version(1), version(1), last.promise], [saved(3)])
    if (undo) {
      await remoteEdit()
      await click('[data-other-edit] button')
    } else {
      await click('[data-kept-words] button')
      await click('[data-kept-words] button')
    }
    assert.equal(reads(), undo ? 4 : 3)
    await act(async () => type(true))
    assert.ok(canvas.hasPendingChanges())
    await last.release(version(3))
    assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
  })
}

for (const field of [undefined, 'body']) {
  test(`discarding a second ${field ? 'field' : 'document'} refusal preserves the first across reopen`, async (t) => {
    const docKey = keptKey('-', null, 'article', 'p', field)
    const invalid = {ok: false, status: 422, rev: 1, message: 'Invalid'} as const
    const target = {type: 'article', field}
    const first = await mount(t, [version(1)], [invalid], target)
    await first.edit()
    await first.unmount()
    assert.equal(readKept(docKey)?.blocks[0]?.text, 'xA')
    const second = await mount(t, [version(2, [b]), version(2, [b])], [invalid], target)
    assert.ok(second.box.querySelector('[data-kept-words]'))
    await second.edit()
    assert.equal(readKept(docKey)?.blocks[0]?.text, 'xB')
    await second.click('.pd-conflict button:last-child')
    await second.unmount()
    assert.equal(readKept(docKey)?.blocks[0]?.text, 'xA')
  })

  test(`Put back finishes only the offered copy when newer typing arrives in a ${field ? 'field' : 'document'}`, async (t) => {
    const docKey = keptKey('-', null, 'article', 'p', field)
    keep(docKey, {at: 1, rev: 'before', blocks: [b]})
    const last = delayedRead()
    const {box, type, click, reads, writes} = await mount(t, [version(1), version(1), last.promise], [saved(2)], {type: 'article', field})
    await click('[data-kept-words] button')
    await click('[data-kept-words] button')
    assert.equal(reads(), 3)
    await act(async () => type(true))
    await last.release(version(2, [b]))
    assert.equal(writes.length, 1)
    assert.equal(readKept(docKey)?.blocks[0]?.text, 'xA')
    assert.ok(box.querySelector('[data-kept-words]'))
    await click('[data-kept-words] button:last-child')
    assert.equal(readKept(docKey), null, 'the restored copy has already been retired')
  })
}

// Core's code textarea has its own 300 ms timer outside ProseMirror. Use
// the actual node view whenever the shipped bundle is available.
for (const action of ['Put back', 'Undo', 'Unmount']) {
  test(action + ' captures a code input before the private node timer fires', async (t) => {
    const last = delayedRead()
    const shown = version(2, [a, code])
    const undo = action === 'Undo'
    if (action === 'Put back') keep(key, {at: 1, rev: 1, paperId: 'p', blocks: [b]})
    const {canvas, codeArea, click, remoteEdit, reads, unmount, writes} = await mount(t,
      undo ? [version(1), shown, shown, last.promise] : [shown, shown, last.promise], [saved(3)])
    if (undo) {
      await remoteEdit()
      await click('[data-other-edit] button')
    } else if (action === 'Put back') {
      await click('[data-kept-words] button')
      await click('[data-kept-words] button')
    }
    if (action !== 'Unmount') assert.equal(reads(), undo ? 4 : 3)
    const area = codeArea()
    area.value = 'new code'
    area.dispatchEvent(new win.Event('input', {bubbles: true}))
    assert.equal(canvas.hasPendingChanges(), false, 'Core cannot see this node timer yet')
    if (action === 'Unmount') await unmount()
    else await last.release(version(3, [b]))
    assert.equal(writes.length, action === 'Unmount' ? 0 : 1)
    assert.equal(readKept(key)?.blocks.find((block) => block.id === 'code')?.value, 'new code')
  })
}

test('a late 422 discard cannot dismiss a newer 412 or strand the conflict guard', async (t) => {
  const discard = delayedRead()
  const {edit, click, box, writes} = await mount(t, [version(1), discard.promise, version(2), version(3)],
    [{ok: false, status: 422, rev: 1, message: 'Invalid'}, refused(1), saved(3)])
  await edit()
  await click('.pd-conflict button:last-child')
  await edit()
  assert.ok(box.querySelector('[data-conflict]'))
  await discard.release(version(1))
  assert.ok(box.querySelector('[data-conflict]'), 'newer conflict card survives the old discard')
  await click('[data-conflict] button')
  await edit()
  assert.equal(writes[2]?.bpmlView, version(2).bpmlView)
})

test('a deferred live view lands on blur and only then supplies the next save fence', async (t) => {
  const {canvas, codeArea, box, remoteEdit, edit, writes} = await mount(t,
    [version(1, [a, code]), version(2, [b]), version(3)], [saved(3)])
  const area = codeArea()
  area.focus()
  await remoteEdit()
  assert.equal(canvas.recoverySnapshot().blocks[0]?.text, 'A')
  assert.equal(box.querySelector('[data-other-edit]'), null)
  await act(async () => {
    area.blur()
    await new Promise((done) => setTimeout(done, 10))
  })
  assert.equal(canvas.recoverySnapshot().blocks[0]?.text, 'B')
  assert.ok(box.querySelector('[data-other-edit]'))
  await edit()
  assert.equal(writes[0]?.bpmlView, version(2).bpmlView)
})

test('a divergent own echo also waits for Studio to capture code typing on blur', async (t) => {
  const {canvas, codeArea, edit, writes, unmount} = await mount(t,
    [version(1, [a, code]), version(3, [b])], [saved(2)])
  const area = codeArea()
  area.focus()
  await edit()
  assert.equal(canvas.recoverySnapshot().blocks[0]?.text, 'xA')
  area.value = 'edited during echo'
  area.dispatchEvent(new win.Event('input', {bubbles: true}))
  await act(async () => {
    area.blur()
    await new Promise((done) => setTimeout(done, 10))
  })
  assert.equal(readKept(key)?.blocks.find((block) => block.id === 'code')?.value, 'edited during echo')
  assert.equal(writes.length, 1)
  await unmount()
})

test('a live update deferred before 412 cannot erase a code edit on blur', async (t) => {
  const live = delayedRead()
  const remote = version(2, [b])
  const {remoteEdit, type, canvas, codeArea, box, click, writes} = await mount(t,
    [version(1, [a, code]), live.promise, remote], [refused(1)])
  await remoteEdit()
  await act(async () => type(true))
  await live.release(remote)
  await act(async () => canvas.flushPendingChanges())
  assert.ok(box.querySelector('[data-conflict]'))
  const area = codeArea()
  area.focus()
  area.value = 'new code'
  area.dispatchEvent(new win.Event('input', {bubbles: true}))
  assert.equal(canvas.hasPendingChanges(), false)
  await act(async () => {
    area.blur()
    await new Promise((done) => setTimeout(done, 10))
  })
  await click('[data-conflict] button')
  assert.equal(writes.length, 1)
  assert.equal(readKept(key)?.blocks.find((block) => block.id === 'code')?.value, 'new code')
})

test('a live read that races the debounce captures the unsent words before deferring', async (t) => {
  const live = delayedRead()
  const {remoteEdit, type, canvas} = await mount(t, [version(1), live.promise], [])
  await remoteEdit()
  await act(async () => type(true))
  assert.ok(canvas.hasPendingChanges())
  await live.release(version(2, [b]))
  assert.equal(readKept(key)?.blocks[0]?.text, 'xA')
})

test('an own echo releases newer debounced typing as its own batch without an extra recovery offer', async (t) => {
  const echo = delayedRead()
  const {edit, type, writes} = await mount(t, [version(1), echo.promise, version(3, [{...a, text: 'xxA'}])], [saved(2), saved(3)])
  await edit()
  await act(async () => type(true))
  await echo.release(version(2, [{...a, text: 'xA'}]))
  assert.deepEqual(writes.map((w) => w.ifRev), [1, 2])
  assert.equal(readKept(key), null)
})

for (const overlap of [true, false]) {
  test(`synchronous batch 2 after acknowledgement ${overlap ? 'conflicts on the new paragraph' : 'retries a disjoint change'}`, async (t) => {
    const echo = delayedRead()
    const race = delayedRead()
    const {canvas, writes, box} = await mount(t,
      [version(1, overlap ? [b] : [b, a]), echo.promise, race.promise, version(4, [b, {...a, text: 'xxA'}])],
      [saved(2), refused(2), saved(4)], {type: 'article'})
    // B occupies positions 0–3. Batch 1 creates or changes the paragraph after it.
    const typeInSecond = () => {
      if (canvas instanceof Canvas) canvas.type(true, 1)
      else canvas._editor.commands.insertContentAt(4, 'x')
    }
    await act(async () => {
      if (!overlap) typeInSecond()
      else if (canvas instanceof Canvas) {
        canvas.draft = [b, a]
        canvas.resendPendingOps()
      } else canvas._editor.commands.insertContentAt(3, {type: 'paragraph', content: [{type: 'text', text: 'A'}]})
      canvas.flushPendingChanges()
    })
    const paragraph = overlap ? writes[0]!.ops.find((op) => op.op === 'insert-after')?.block as Block : {...a, text: 'xA'}
    assert.ok(paragraph?.id)
    await act(async () => typeInSecond())
    assert.equal(writes.length, 1)
    await echo.release(version(2, [b, paragraph]))
    assert.deepEqual(writes.map((w) => w.ifRev), [1, 2])
    assert.equal(writes[1]?.ops[0]?.id, paragraph.id)
    await race.release(version(3, overlap ? [b, {...paragraph, text: 'theirs'}] : [{...b, text: 'theirs'}, paragraph]))
    assert.deepEqual(writes.map((w) => w.ifRev), overlap ? [1, 2] : [1, 2, 3])
    assert.equal(!!box.querySelector('[data-conflict]'), overlap)
  })
}

test('only replaceCanvas may seed, defer, echo or replace the editor blocks', () => {
  const source = readFileSync(new URL('../components/PortableDocEditor.tsx', import.meta.url), 'utf8')
  const outside = source.replace(/  function replaceCanvas\([\s\S]*?\n  \}/, '')
  const replacements = /\.(?:resolveConflictWithServerBlocks|applyServerBlocks(?:IfIdle)?|acknowledgeOps|setBlocks)\s*\(|\.blocks\s*=(?!=)/g
  assert.deepEqual(outside.match(replacements) ?? [], [])
  assert.ok(source.match(replacements)?.length)
  // Core can queue both unmarked live updates and divergent 'own' echoes.
  for (const call of source.matchAll(/\.applyServerBlocks\((.*)\)/g)) {
    assert.match(call[1]!, /mode: 'own-stale'/)
  }
})

test('J10 holds a live replacement while the waking body has keys outside Core', async (t) => {
  let waking = true
  const {canvas, remoteEdit, edit, writes} = await mount(t, [version(1), version(2, [b]), null], [saved(3)],
    {type: 'post', field: 'body', deferForWake: () => waking})
  await remoteEdit()
  assert.equal(canvas.recoverySnapshot().blocks[0]?.text, 'A')
  waking = false
  await edit()
  assert.equal(writes[0]?.ifRev, 1)
  assert.equal(canvas.recoverySnapshot().blocks[0]?.text, 'xA')
})

// happy-dom has no execCommand. Dispatch through Core's input handlers when
// mounted, including the card keymap that consumes text on a selected object.
type BodyView = {
  state: {selection: {from: number; to: number}; tr: {insertText(text: string): unknown}}
  dispatch(tr: unknown): void
  someProp(name: string, visit: (handle: (view: BodyView, ...args: unknown[]) => boolean) => boolean): boolean
}
type BodyHost = InstanceType<typeof win.HTMLElement> & {
  _editor?: {view: BodyView}
  selectBlock(id: string): boolean
  run(command: string, args: {type: string}): boolean
  flushPendingChanges(): void
}

async function renderBody(t: TestContext, blocks: Block[], wrap = (body: React.ReactElement) => body) {
  const schema = JSON.parse(readFileSync(new URL('../../../fixtures/barkpark-schema/post.json', import.meta.url), 'utf8'))
  const field = schema.fields.find((f: Field) => f.name === 'body')
  const {FieldView, DocIdContext, DocTypeContext} = await import('../components/Fields.tsx')
  const {loadDocEditors} = await import('../components/DocEditors.tsx')
  await loadDocEditors()
  return renderEditor(t, wrap(h(DocIdContext.Provider, {value: 'post-29'}, h(DocTypeContext.Provider, {value: 'post'},
    h(FieldView, {field, path: 'body', value: {blocks}, openRef: () => ({href: '', selected: false, active: false}), onChange: () => {}})))))
}

test('J10 pauses a waking field with kept words when the URL switches to a revision', async (t) => {
  const {FormDisabledContext} = await import('../components/Fields.tsx')
  const {parsePanes} = await import('./panes.ts')
  const {formLocked} = await import('./form-lock.ts')
  let navigate!: (url: string) => void
  const draft = 'post;post-29'
  function Pane({body}: {body: React.ReactElement}) {
    const [url, setUrl] = useState(draft)
    navigate = setUrl
    const pane = parsePanes(url).at(-1)!
    const locked = formLocked({revision: pane.kind === 'doc' && !!pane.rev, published: false, scheduled: false, gone: false, canWrite: true})
    return h(FormDisabledContext.Provider, {value: locked}, body)
  }
  const key = keptKey('-', null, 'post', 'post-29', 'body')
  keep(key, {at: 1, rev: 'r1', blocks: [b]})
  const first = delayedRead()
  read = () => first.promise
  const replayed: string[] = []
  Object.assign(win.document, {execCommand: (_cmd: string, _ui: boolean, text: string) => replayed.push(text)})
  t.after(() => { Reflect.deleteProperty(win.document, 'execCommand') })
  // The kept copy wakes the editor. Switch before the first read finishes.
  const {box} = await renderBody(t, [a], (body) => h(Pane, {body}))
  win.dispatchEvent(new win.KeyboardEvent('keydown', {key: 'x', cancelable: true}))
  await act(async () => navigate(draft + ',rev=published'))
  await first.release({rev: 'r1', blocks: [a]})
  const settle = async () => {
    const canvas = box.querySelector<BodyHost>('bp-paper-canvas')!
    if (!canvas._editor) {
      const pm = win.document.createElement('div')
      pm.className = 'ProseMirror'
      canvas.appendChild(pm)
    }
    await act(async () => { await new Promise((done) => setTimeout(done, 70)) })
  }
  await settle()
  assert.deepEqual(replayed, [])
  assert.equal(box.querySelector('[data-kept-words]'), null)
  assert.equal(readKept(key)?.blocks[0]?.id, 'b')
  await act(async () => navigate(draft))
  await settle()
  assert.deepEqual(replayed, ['x'])
  assert.ok(box.querySelector('[data-kept-words]'))
})

test('J10 applies a live update when a long wake replay ends with caret moves only', async (t) => {
  const first = delayedRead()
  let reads = 0
  read = () => ++reads === 1 ? first.promise : {rev: 'r2', blocks: [b]}
  const {box, qc} = await renderBody(t, [a])
  // happy-dom has no Selection.modify. Hold each move until selectionchange
  // or the field's 150 ms fallback. No input or blur will trigger a retry.
  const selection = win.getSelection()!
  let moves = 0
  Object.assign(selection, {modify: () => { moves++ }})
  Object.assign(win.document, {caretRangeFromPoint: () => null})
  t.after(() => {
    Reflect.deleteProperty(selection, 'modify')
    Reflect.deleteProperty(win.document, 'caretRangeFromPoint')
  })
  await act(async () => { box.querySelector<InstanceType<typeof win.HTMLElement>>('#body')!.click() })
  const count = 8
  for (let i = 0; i < count; i++) win.dispatchEvent(new win.KeyboardEvent('keydown', {key: 'ArrowRight', cancelable: true}))
  await first.release({rev: 'r1', blocks: [a]})
  const canvas = box.querySelector<BodyHost & {blocks: Block[]}>('bp-paper-canvas')!
  if (!canvas._editor) {
    const pm = win.document.createElement('div')
    pm.className = 'ProseMirror'
    canvas.appendChild(pm)
  }
  await act(async () => {
    qc.setQueryData(['doc', 'post-29'], {_rev: 'r2'})
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  assert.equal(reads, 2)
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)) })
  assert.ok(moves > 0 && moves < count)
  assert.equal(canvas.blocks[0]?.id, 'a')
  await act(async () => {
    for (let i = moves; i <= count; i++) {
      win.document.dispatchEvent(new win.Event('selectionchange'))
      await Promise.resolve()
    }
  })
  assert.equal(moves, count)
  assert.equal(canvas.blocks[0]?.id, 'b')
})

for (const early of [true, false]) {
  test(`J10 keeps text, Enter and text typed ${early ? 'before mount' : 'while selecting the waking card'}`, async (t) => {
    const blocks = [
      {id: 'h29', type: 'heading', level: 2, content: [{type: 'text', value: 'Heading'}]},
      {id: 'p29', type: 'paragraph', content: [{type: 'text', value: 'Body paragraph for post 29.'}]},
      {id: 'co29', type: 'callout', tone: 'info', content: [{type: 'text', value: 'A custom block.'}]},
    ]
    const first = delayedRead()
    const writes: Write[] = []
    read = () => first.promise
    write = (data) => {
      writes.push(data)
      const added = data.ops.filter((op) => op.op === 'insert-after').map((op) => op.block as Block)
      read = () => ({rev: 'r2', blocks: [...blocks, ...added]})
      return {ok: true, rev: 'r2'}
    }
    const {box} = await renderBody(t, blocks)
    const card = box.querySelector<InstanceType<typeof win.HTMLElement>>('[data-bp-id="co29"]')!
    const range = win.document.createRange()
    range.setStart(card.querySelector('span')!.firstChild!, 0)
    const keys = () => {
      for (const key of [...'XYZZY', 'Enter', ...'Plugh']) win.dispatchEvent(new win.KeyboardEvent('keydown', {key, cancelable: true}))
    }
    const lines: string[] = []
    let replayed = false
    const host = () => box.querySelector<BodyHost>('bp-paper-canvas')!
    const prepare = () => {
      const canvas = host()
      if (!canvas._editor) {
        const pm = win.document.createElement('div')
        pm.className = 'ProseMirror'
        canvas.appendChild(pm)
        canvas.selectBlock = (id) => id === 'co29'
        canvas.run = () => (lines.push(''), true)
      }
      const select = canvas.selectBlock.bind(canvas)
      canvas.selectBlock = (id) => {
        const selected = select(id)
        if (!early) keys()
        return selected
      }
    }
    // Observe the new element before the field polls for its caret.
    const observer = new win.MutationObserver(() => {
      if (host()) { observer.disconnect(); prepare() }
    })
    observer.observe(box, {childList: true, subtree: true})
    t.after(() => observer.disconnect())
    Object.assign(win.document, {
      caretRangeFromPoint: () => range,
      execCommand(command: string, _: boolean, text: string) {
        const view = host()._editor?.view
        if (text === 'Plugh') replayed = true
        if (!view) {
          if (command === 'insertParagraph') lines.push('')
          else if (lines.length) lines[lines.length - 1] += text
        } else if (command === 'insertParagraph') {
          const enter = new win.KeyboardEvent('keydown', {key: 'Enter', code: 'Enter', keyCode: 13})
          view.someProp('handleKeyDown', (handler) => handler(view, enter))
        } else {
          const {from, to} = view.state.selection
          if (!view.someProp('handleTextInput', (handler) => handler(view, from, to, text))) view.dispatch(view.state.tr.insertText(text))
        }
        return true
      },
    })
    t.after(() => {
      Reflect.deleteProperty(win.document, 'execCommand')
      Reflect.deleteProperty(win.document, 'caretRangeFromPoint')
    })
    await act(async () => { card.click() })
    assert.equal(host(), null)
    if (early) keys()
    await first.release({rev: 'r1', blocks})
    await act(async () => {
      for (let i = 0; !replayed && i < 100; i++) await new Promise((resolve) => setTimeout(resolve, 10))
    })
    if (host()._editor) {
      await act(async () => host().flushPendingChanges())
      for (const op of writes.flatMap((w) => w.ops)) {
        if (op.op === 'insert-after') lines.push((op.block as {content: {value: string}[]}).content[0]!.value)
      }
    }
    assert.deepEqual(lines, ['XYZZY', 'Plugh'])
  })
}

// D16: the "Could not save" card goes when the page says what is stored, and only then.
const invalid = {ok: false, status: 422, rev: 1, message: 'Invalid'} as const
async function refusing(t: TestContext, blocks: Block[], field?: string) {
  const every = globalThis.setInterval
  globalThis.setInterval = ((run: () => void, ms: number) => every(run, ms / 20)) as typeof every // the check runs every 700 ms
  t.after(() => { globalThis.setInterval = every })
  // Only a document's own canvas is given its fields' titles.
  const labels = field ? undefined : {title: 'Title'}
  const page = await mount(t, Array.from({length: 40}, () => version(1, blocks)), Array(20).fill(invalid), {type: 'article', field, labels})
  return {
    ...page,
    status: () => page.box.querySelector('.pd-status')?.textContent,
    kept: () => readKept(keptKey('-', null, 'article', 'p', field)),
    wait: () => act(async () => { await new Promise((done) => setTimeout(done, 120)) }),
  }
}
const button = {id: 'k', type: 'action', href: '/a', label: 'Go'}
const bare = {id: 'k', type: 'action', href: '/a'}
const bound = {id: 'k', type: 'field-string', fieldName: 'title', value: 'V'}
const tabs = (label?: string) => ({id: 'k', type: 'tabs', tabs: [{id: 'i', ...(label !== undefined && {label}), children: []}]})

for (const field of [undefined, 'body']) {
  const where = field ? 'a text field' : 'a document'
  const cases: [string, Block, Block][] = [
    ["a button's label", button, {...button, label: 'Go now'}],
    ["a note's label", {id: 'k', type: 'note', label: 'Tip', text: 'N'}, {id: 'k', type: 'note', label: 'Warning', text: 'N'}],
    ['a label in a section', {id: 'k', type: 'section', title: 'S', blocks: [button]}, {id: 'k', type: 'section', title: 'S', blocks: [{...button, label: 'Go now'}]}],
    ...(field ? [] : [["a bound field block's label", bound, {...bound, label: 'Words'}] as [string, Block, Block]]),
  ]
  for (const [name, stored, changed] of cases) {
    test(`${where}: a refused change of ${name} stays unsaved and kept, and clears once it is as stored`, {skip: !!process.env.BARKPARK_CANVAS_BUNDLE && 'drives the stand-in canvas'}, async (t) => {
      const {canvas, status, kept, wait} = await refusing(t, [a, stored], field)
      const page = canvas as Canvas
      const put = (block: Block) => act(async () => { page.draft = [a, block]; page.resendPendingOps() })
      if (stored === bound) assert.equal(page.blocks[1]?.label, 'Title', "the field's title is shown in its block")
      await put(changed)
      assert.equal(status(), 'Not saved')
      await wait()
      assert.equal(status(), 'Not saved')
      assert.deepEqual(kept()?.blocks.at(-1), changed)
      page.draft = page.blocks
      await wait()
      assert.equal(status(), 'Saved')
      assert.equal(kept(), null)
    })
  }
}

for (const [name, stored, shown] of [
  ['a button', bare, {...bare, label: ''}],
  ['a tab', tabs(''), tabs()],
] as [string, Block, Block][]) {
  test(`an empty label on ${name} is the same as none`, {skip: !!process.env.BARKPARK_CANVAS_BUNDLE && 'drives the stand-in canvas'}, async (t) => {
    const {canvas, status, wait} = await refusing(t, [a, stored])
    const page = canvas as Canvas
    await act(async () => { page.draft = [{...a, text: 'xA'}, shown]; page.resendPendingOps() })
    assert.equal(status(), 'Not saved')
    page.draft = [a, shown]
    await wait()
    assert.equal(status(), 'Saved')
  })
}

// The same with the shipped canvas: words typed in the label itself.
const shipped = {skip: !process.env.BARKPARK_CANVAS_BUNDLE && 'needs the shipped canvas'}
type Shipped = {
  flushPendingChanges(): void
  recoverySnapshot(): {blocks: Block[]}
  _editor: {commands: {insertContentAt(at: number, text: string): void; deleteRange(range: {from: number; to: number}): void}; view: {nodeDOM(at: number): unknown}; state: {doc: {firstChild: {nodeSize: number}}}}
}
type Html = InstanceType<typeof win.HTMLElement>
function labelOf(canvas: Shipped) {
  const {state, view} = canvas._editor
  const block = view.nodeDOM(state.doc.firstChild.nodeSize) as Html
  return [...block.querySelectorAll('*')].map((el) => el as unknown as Html).find((el) => el.contentEditable === 'plaintext-only')!
}
const typeLabel = (canvas: Shipped, words: string) => act(async () => {
  const label = labelOf(canvas)
  label.textContent = words
  label.dispatchEvent(new win.Event('input', {bubbles: true}))
  label.dispatchEvent(new win.Event('blur', {bubbles: true}))
  canvas.flushPendingChanges()
})
const now = (canvas: Shipped) => canvas.recoverySnapshot().blocks[1]

for (const [name, stored, words] of [['a button', button, 'Go'], ['a bound field block', bound, 'Title']] as [string, Block, string][]) {
  test(`shipped canvas: a refused label typed on ${name} stays unsaved and kept, and clears once it is as stored`, shipped, async (t) => {
    const {canvas, status, kept, wait} = await refusing(t, [a, stored])
    const page = canvas as unknown as Shipped
    await typeLabel(page, 'Typed')
    assert.equal(now(page)?.label, 'Typed')
    await wait()
    assert.equal(status(), 'Not saved')
    assert.equal(kept()?.blocks[1]?.label, 'Typed')
    await typeLabel(page, words)
    await wait()
    assert.equal(status(), 'Saved')
  })
}

test('shipped canvas: a tab stored with an empty label is as stored', shipped, async (t) => {
  const {canvas, status, wait} = await refusing(t, [a, tabs('')])
  const page = canvas as unknown as Shipped
  await act(async () => { page._editor.commands.insertContentAt(1, 'x'); page.flushPendingChanges() })
  assert.equal(status(), 'Not saved')
  assert.equal('label' in (now(page)!.tabs as object[])[0]!, false)
  await act(async () => { page._editor.commands.deleteRange({from: 1, to: 2}); page.flushPendingChanges() })
  await wait()
  assert.equal(status(), 'Saved')
})
