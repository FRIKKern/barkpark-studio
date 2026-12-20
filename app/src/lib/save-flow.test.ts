// A second round of saves changes nothing (task-7777e1ba8c35d896): lib/edits.ts itself, as the
// browser runs it (write, send, the refusal and retry paths, applyServer, recoverPending), with
// lib/edit-bases.ts rebase() and the Portable Text merge, against a Barkpark kept in memory
// with its field fence. Only the network, the studio's server side and IndexedDB are stood in
// for (save-flow.hooks.mjs). Two pastes into one block: this page pastes "XX¶yy¶zz " at its
// start, another editor's save adds " one two three" at its end. In each case the stored text
// has every word once; then the same frames, faults and the editor's own value come again (a
// resend, a blur) and the stored text is the same.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {test, type TestContext} from 'node:test'
import {QueryClient} from '@tanstack/react-query'
import type {FieldLock} from './doc-lock.ts'
import type {Pending} from './pending-edits.ts'

register('./save-flow.hooks.mjs', import.meta.url)
const {freshItems} = await import('./pt-value.ts')
const {mergeBlock} = await import('./pt-keep.ts')
const {keptText} = await import('./kept-text.ts')
const {applyPaths, getPath, setPath} = await import('./paths.ts')
const {applyPatches, makePatches, parsePatch} = await import('@sanity/diff-match-patch')

type Doc = Record<string, unknown> & {_rev: string; _updatedAt: string}
type Block = {_type: string; _key: string; style: string; markDefs: unknown[]; children: {_type: string; _key: string; text: string; marks: string[]}[]}
const ID = 'post-save-flow'
const J = JSON.stringify
const clone = <T,>(v: T): T => JSON.parse(J(v))
const blk = (key: string, text: string, span = `${key}s`): Block => ({_type: 'block', _key: key, style: 'normal', markDefs: [], children: [{_type: 'span', _key: span, text, marks: []}]})
const texts = (v: unknown) => (v as Block[]).map((b) => b.children.map((c) => c.text).join(''))
const WORDS = ['Above', 'XX', 'yy', 'zz', 'Start text', 'one two three', 'Below']
const tick = (ms = 0) => new Promise((go) => setTimeout(go, ms))

// navigator.onLine: Node has a navigator, without it (edits.ts would wait for a network).
Object.defineProperty(globalThis.navigator, 'onLine', {value: true, configurable: true})

/** IndexedDB as lib/pending-edits.ts uses it: one store, kept across "reloads". */
const idb = new Map<string, unknown>()
/** While true, every put fails as a full or blocked IndexedDB does. */
let putFails = false
/** While true, put's request succeeds but its transaction aborts before committing (e.g. quota on commit). */
let putAborts = false
type MockTx = {objectStore: () => typeof store; oncomplete?: () => void; onabort?: () => void; onerror?: () => void}
let activeTx: MockTx | undefined
const later = <T,>(result: () => T) => {
  const req: {result?: T; onsuccess?: () => void; onerror?: () => void} = {}
  queueMicrotask(() => ((req.result = result()), req.onsuccess?.()))
  return req
}
const inRange = (k: string, r?: {lower: string; upper: string}) => !r || (k >= r.lower && k <= r.upper)
const store = {
  put: (v: unknown, k: string) => {
    const tx = activeTx
    if (putFails) {
      // A write IndexedDB refuses (quota, a blocked store): it calls onerror and stores nothing.
      const req: {onsuccess?: () => void; onerror?: () => void} = {}
      queueMicrotask(() => (req.onerror?.(), tx?.onerror?.()))
      return req
    }
    if (putAborts) {
      // Request succeeds first, then the transaction aborts before commit (nothing persisted).
      const req: {result?: unknown; onsuccess?: () => void; onerror?: () => void} = {}
      queueMicrotask(() => {
        req.result = k
        req.onsuccess?.()
        queueMicrotask(() => tx?.onabort?.())
      })
      return req
    }
    const req = later(() => void idb.set(k, structuredClone(v)))
    queueMicrotask(() => queueMicrotask(() => tx?.oncomplete?.()))
    return req
  },
  delete: (k: string) => {
    const tx = activeTx
    const req = later(() => void idb.delete(k))
    queueMicrotask(() => queueMicrotask(() => tx?.oncomplete?.()))
    return req
  },
  get: (k: string) => later(() => structuredClone(idb.get(k))),
  getAll: (r?: {lower: string; upper: string}) => later(() => [...idb].filter(([k]) => inRange(k, r)).map(([, v]) => structuredClone(v))),
  getAllKeys: (r?: {lower: string; upper: string}) => later(() => [...idb.keys()].filter((k) => inRange(k, r))),
}
Object.assign(globalThis, {
  indexedDB: {
    open: () =>
      later(() => ({
        transaction: () => {
          const tx: MockTx = {objectStore: () => store}
          activeTx = tx
          return tx
        },
      })),
  },
  IDBKeyRange: {bound: (lower: string, upper: string) => ({lower, upper})},
})

const retired = new Set<string>()
/** Barkpark, one document: revisions, the field fence, live frames, faults to order. */
class Server {
  doc!: Doc
  history: Doc[] = []
  n = 0
  /** For the next writes, in order: refused with a 500, landed with its answer lost, held until `release`. */
  faults: ('500' | 'lost' | 'hold')[] = []
  release = () => {}
  /** A write is held now (waiting for `release`). */
  holding = false
  /** Until a write is held (the save that was flushed has come in). */
  async held() {
    for (let i = 0; i < 400 && !this.holding; i++) await tick(5)
    assert.ok(this.holding, 'the save came in')
  }
  /** Pages that are gone (reloaded), for every server after too: a test's retry timers write nothing into the next test's. */
  gone = retired
  onRead?: () => void
  /** Revisions the history lists (Barkpark's may leave some out): all, unless set. */
  listed?: (d: Doc) => boolean
  /** Writes that set a field whole (`ptBody`), by field. */
  whole = new Map<string, number>()
  constructor(fields: Record<string, unknown>) {
    this.stamp({_id: `drafts.${ID}`, _publishedId: ID, _type: 'post', _draft: true, _hasPublished: false, ...fields})
  }
  /** Who wrote each revision: a page (`?page=…`) or another editor. */
  by = new Map<string, string>()
  stamp(d: Record<string, unknown>, by = 'theirs'): Doc {
    this.n++
    this.doc = {...clone(d), _rev: `r${this.n}`, _updatedAt: `2026-11-19T00:00:00.${String(this.n).padStart(6, '0')}Z`}
    this.history.push(this.doc)
    this.by.set(this.doc._rev, by)
    return clone(this.doc)
  }
  /** Another editor's save. */
  theirs(field: string, value: (now: unknown) => unknown): Doc {
    return this.stamp(setPath(this.doc, field, value(clone(this.doc[field]))))
  }
  async read(page: string) {
    if (this.gone.has(page)) return new Promise(() => {})
    const d = clone(this.doc)
    this.onRead?.()
    return d
  }
  async fetch(page: string, url: string, init: {body?: string}) {
    // A page that is gone writes nothing more (signed out there: no retry timers left behind).
    if (this.gone.has(page)) return answer(401, {error: {code: 'session_lost', message: 'The page is gone'}})
    // History reads (lib/edits.ts valuesBefore): newest first; a revision's content by its id.
    if (url.includes('/v1/data/history/')) return answer(200, {revisions: [...this.history].reverse().filter((h) => this.listed?.(h) ?? true).map((h) => ({id: h._rev, rev: h._rev, status: 'draft'}))})
    if (url.includes('/v1/data/revision/')) return answer(200, {revision: {content: clone(this.history.find((h) => h._rev === url.split('/').at(-1)))}})
    const fault = this.faults.shift()
    if (fault === 'hold') await new Promise<void>((go) => ((this.holding = true), (this.release = () => ((this.holding = false), go()))))
    if (fault === '500') return answer(500, {error: {code: 'internal_error', message: 'Internal Server Error'}})
    let doc: Record<string, unknown> = this.doc
    const warnings: {code: string}[] = []
    for (const m of JSON.parse(init.body!).mutations as {patch: {ifRevisionID?: string; fence?: string; set?: Record<string, unknown>; unset?: string[]; diffMatchPatch?: Record<string, string>}}[]) {
      const p = m.patch
      if (p.ifRevisionID) {
        const at = this.history.find((h) => h._rev === p.ifRevisionID)
        const roots = [...Object.keys(p.set ?? {}), ...(p.unset ?? [])].map((f) => f.split(/[.[]/)[0]!)
        // Barkpark's field fence: a stale rev passes when the fields it writes are unchanged since.
        const ok = p.fence === 'fields' ? !!at && roots.every((f) => J(at[f]) === J(doc[f])) : p.ifRevisionID === this.doc._rev
        if (!ok) return answer(412, {error: {code: 'precondition_failed', message: 'document revision mismatch'}})
      }
      for (const f of Object.keys(p.set ?? {})) if (/^\w+$/.test(f)) this.whole.set(f, (this.whole.get(f) ?? 0) + 1)
      doc = applyPaths(doc, Object.entries(p.set ?? {}))
      for (const u of p.unset ?? []) doc = setPath(doc, u, undefined)
      // A span patch goes onto the text there now (not fenced); a span that is gone: unmatched.
      for (const [path, patch] of Object.entries(p.diffMatchPatch ?? {})) {
        const now = getPath(doc, path)
        if (typeof now !== 'string') warnings.push({code: 'patch.path_unmatched'})
        else doc = setPath(doc, path, applyPatches(parsePatch(patch), now, {allowExceedingIndices: true})[0])
      }
    }
    const saved = this.stamp(doc, page)
    if (fault === 'lost') throw new TypeError('fetch failed')
    return answer(200, {transactionId: saved._rev, results: [{id: ID, operation: 'update', document: saved}], ...(warnings.length ? {warnings} : {})})
  }
}
const answer = (status: number, body: unknown) => ({ok: status < 300, status, json: async () => body})

let server: Server
;(globalThis as Record<string, unknown>).saveFlowServer = {
  fetch: (page: string, ...a: [string, {body?: string}]) => server.fetch(page, ...a),
  read: (page: string) => server.read(page),
}
const merges = () => ((globalThis as Record<string, unknown>).saveFlowMerges ??= []) as {page: string; rev: string; field: string; base: string}[]

type Edits = typeof import('./edits.ts')
/** A browser page: its own lib/edits.ts (and everything it imports), its own query cache. */
async function open(name: string) {
  const E = (await import(`./edits.ts?page=${name}`)) as Edits
  const qc = new QueryClient()
  qc.setQueryData(['doc', ID], clone(server.doc))
  const held = () => qc.getQueryData<Doc>(['doc', ID])!
  // The Portable Text input's save of the field (components/PortableTextInput.tsx): onto the
  // blocks as held now, from what the screen drew (lib/pt-value.ts freshItems).
  const save = (drawn: unknown, next: unknown[]) => E.edit(qc, held() as never, 'ptBody', (now: unknown) => freshItems(drawn, next, now))
  // Until nothing is waiting: what a retry timer would send, sent now.
  const drain = async () => {
    for (let i = 0; i < 40; i++) {
      E.flush(qc, ID)
      if (await Promise.race([E.whenSaved(ID).then(() => true), tick(20).then(() => false)])) return
    }
    assert.fail(`${name}: still saving`)
  }
  // Typing in a span (PortableTextInput's text save): its own patch, onto the span as held then.
  const type = (key: string, from: string, to: string, at = 0) => {
    const own = makePatches(from, to)
    // The span's key as the page holds it (a merge may give a moved text its own span's key).
    const span = (held().ptBody as Block[]).find((b) => b._key === key)!.children.at(at)!._key
    E.edit(qc, held() as never, `ptBody[_key=="${key}"].children[_key=="${span}"].text`, (now: unknown) => applyPatches(own, typeof now === 'string' ? now : '')[0])
  }
  return {name, E, qc, held, save, type, drain, frame: (d: Doc) => E.applyServer(qc, clone(d) as never)}
}

const paste = (drawn: Block[]) => drawn.flatMap((b) => (b._key === 'b1' ? [blk('b1', 'XX', 'p1'), blk('y', 'yy'), blk('z', `zz ${b.children[0]!.text}`)] : [b]))
const addWords = (now: unknown) => (now as Block[]).map((b) => (b._key === 'b1' ? blk('b1', `${b.children[0]!.text} one two three`) : b))

/** Every word once in what Barkpark stores; then the same again changes nothing. */
async function rounds(name: string, first: (page: Awaited<ReturnType<typeof open>>) => Promise<{again: () => Promise<void>}>) {
  server = new Server({title: 'Save flow', ptBody: [blk('a', 'Above'), blk('b1', 'Start text'), blk('c', 'Below')]})
  merges().length = 0
  const page = await open(name)
  const {again} = await first(page)
  const once = (when: string) => {
    const all = texts(server.doc.ptBody).join('|')
    for (const w of WORDS) assert.equal(all.split(w).length - 1, 1, `${name}, ${when}: "${w}" in ${J(texts(server.doc.ptBody))}`)
  }
  once('round 1')
  const round1 = J(server.doc.ptBody)
  await again()
  once('round 2')
  assert.equal(J(server.doc.ptBody), round1, `${name}: round 2 changed the stored text`)
  // A merge takes in each server revision once, from one base, and never one of the page's own
  // writes as someone else's: those words are not merged in again (no text guess keeps them once).
  if (process.env.FLOW_LOG) console.log(name, J({revs: server.n, merged: merges().map((m) => `${m.page} ${m.rev}`), stored: texts(server.doc.ptBody)}))
  const seen = new Set<string>()
  for (const m of merges()) {
    assert.notEqual(server.by.get(m.rev), m.page, `${name}: ${m.page} merged its own write ${m.rev} as someone else's`)
    const k = `${m.page} ${m.rev} ${m.field} ${m.base}`
    assert.ok(!seen.has(k), `${name}: ${m.page} merged ${m.rev} twice from the same base`)
    seen.add(k)
  }
}

/** Round 2 for a page: the editor sends what it shows, and every frame Barkpark sent comes again, while that is on its way and after. */
const replay = (page: Awaited<ReturnType<typeof open>>, faults: Server['faults'] = []) => async () => {
  server.faults.push(...faults)
  const shown = page.held().ptBody as Block[]
  page.save(shown, shown)
  for (const d of server.history) page.frame(d)
  await page.drain()
  for (const d of server.history) page.frame(d)
}

test('a save refused with a 500, then retried', () =>
  rounds('retry500', async (page) => {
    const drawn = page.held().ptBody as Block[]
    server.theirs('ptBody', addWords)
    server.faults.push('500')
    page.save(drawn, paste(drawn))
    await page.drain()
    return {again: replay(page, ['500'])}
  }))

test('a save refused (412) and merged again', () =>
  rounds('refused', async (page) => {
    const drawn = page.held().ptBody as Block[]
    server.theirs('ptBody', addWords)
    page.save(drawn, paste(drawn))
    await page.drain()
    return {again: replay(page)}
  }))

test('the same server frame twice, while the save is on its way and after it', () =>
  rounds('frame2', async (page) => {
    const drawn = page.held().ptBody as Block[]
    server.faults.push('hold')
    page.save(drawn, paste(drawn))
    await tick(5)
    const theirs = server.theirs('ptBody', addWords)
    page.frame(theirs)
    page.frame(theirs)
    server.release()
    await page.drain()
    page.frame(theirs)
    await page.drain()
    return {again: replay(page)}
  }))

test('two refusals in a row', () =>
  rounds('twice', async (page) => {
    const drawn = page.held().ptBody as Block[]
    server.theirs('ptBody', addWords)
    // Another save lands right after this page reads the document to merge.
    server.onRead = () => ((server.onRead = undefined), server.theirs('ptBody', (now) => (now as Block[]).map((b) => (b._key === 'c' ? blk('c', 'Below four five') : b))))
    page.save(drawn, paste(drawn))
    await page.drain()
    assert.deepEqual(texts(server.doc.ptBody).at(-1), 'Below four five')
    return {again: replay(page)}
  }))

test('a retry after a reload', () =>
  rounds('reload', async (page) => {
    page.E.setKeepScope('s')
    const drawn = page.held().ptBody as Block[]
    server.theirs('ptBody', addWords)
    server.faults.push('500')
    page.save(drawn, paste(drawn))
    await tick(250) // kept in this browser (KEEP_GAP_MS), then the page reloads
    server.gone.add('?page=reload')
    const next = await open('reload2')
    next.E.setKeepScope('s')
    const got = await next.E.recoverPending(next.qc, next.held() as never)
    // Someone saved since: the pane offers the kept edits, and the editor restores them.
    if (got && 'ask' in got) next.E.restorePending(next.qc, next.held() as never, got.ask)
    await next.drain()
    return {again: replay(next)}
  }))

// Typing sent as a span patch while another editor's paste split that block
// (task-30946f2255a30d93, task-ab6d751fa53fbda5): Barkpark puts the patch on the span as it is
// now, where its words are no longer. The span's field as it was before the patch is read
// and this editor's typing merged onto it through the merge exit and its net: every word once,
// deleted letters deleted, and this page's copy is what is stored. `before`: typed before the
// paste's frame comes (the first of it on its way then, when `sent`); `after`: typed once the
// screen shows the split, in the block where the words are now.
type Typed = [key: string, add: (text: string) => string]
async function spanSave(name: string, {before, after = []}: {before: Typed[]; after?: Typed[]}, want: string[], sent = true) {
  server = new Server({title: 'Save flow', ptBody: [blk('a', 'Above'), blk('b1', 'Start text'), blk('c', 'Below')]})
  const page = await open(name)
  const span = (key: string) => (page.held().ptBody as Block[]).find((b) => b._key === key)!.children[0]!.text
  const typeIn = ([key, add]: Typed) => page.type(key, span(key), add(span(key)))
  // The other paste: "QQ¶rr " after "Start ", the block split there (its tail keyed anew).
  const split = (now: unknown) => (now as Block[]).flatMap((b) => (b._key === 'b1' ? [blk('b1', 'Start QQ'), blk('r', `rr ${b.children[0]!.text.slice(6)}`)] : [b]))
  const [first, ...more] = before
  if (sent) server.faults.push('hold')
  typeIn(first!)
  if (sent) page.E.flush(page.qc, ID)
  await (sent ? server.held() : tick(5))
  for (const t of more) typeIn(t)
  page.frame(server.theirs('ptBody', split))
  for (const t of after) typeIn(t)
  server.release()
  await page.drain()
  for (const d of server.history) page.frame(d)
  await page.drain()
  if (process.env.FLOW_LOG) console.log(name, J({stored: texts(server.doc.ptBody), held: texts(page.held().ptBody)}))
  assert.deepEqual(texts(server.doc.ptBody), want, `${name}: stored`)
  assert.deepEqual(texts(page.held().ptBody), want, `${name}: this page's copy`)
  return page
}

const end = (w: string) => (t: string) => `${t} ${w}`
const typing = {before: [['b1', end('four')], ['b1', end('five')]] as Typed[], after: [['r', end('six')]] as Typed[]}
const deleting = {before: [['b1', (t: string) => t.replace('e', '')], ['b1', (t: string) => t.replace('x', '')]] as Typed[]}

test('typing sent as a span patch, and more, while another paste split the block', async () => void (await spanSave('spanType', typing, ['Above', 'Start QQ', 'rr text four five six', 'Below'])))

test('letters deleted as a span patch while another paste split the block stay deleted', async () => void (await spanSave('spanDelete', deleting, ['Above', 'Start QQ', 'rr tt', 'Below'])))

test('typing, the last of it not yet sent when the frame of another paste that split the block comes', async () => void (await spanSave('spanFrame', typing, ['Above', 'Start QQ', 'rr text four five six', 'Below'], false)))

test('letters deleted, the last not yet sent when the frame of another paste that split the block comes', async () => void (await spanSave('spanFrameDelete', deleting, ['Above', 'Start QQ', 'rr tt', 'Below'], false)))

// The field put right goes whole; a span typed only since (the tail's first span here) keeps
// no base from before, or its next key sends the earlier words again.
for (const at of [0, -1])
  test(`typing again in the tail's ${at ? 'last' : 'first'} span after the field was put right: every word once`, async () => {
    const page = await spanSave(`spanAgain${at}`, typing, ['Above', 'Start QQ', 'rr text four five six', 'Below'])
    const tail = () => (page.held().ptBody as Block[]).find((b) => b._key === 'r')!.children.at(at)!.text
    for (const w of ['X', 'Y']) {
      page.type('r', tail(), `${tail()}${w}`, at)
      await page.drain()
      for (const d of server.history) page.frame(d)
      await page.drain()
    }
    const all = texts(server.doc.ptBody).join('|')
    for (const w of ['four', 'five', 'six', 'X', 'Y']) assert.equal(all.split(w).length - 1, 1, `${w} once in ${all}`)
    assert.deepEqual(texts(page.held().ptBody), texts(server.doc.ptBody), 'this page equals stored')
  })

// Two editors typing in one span with no block added or removed: the answer's text is what the
// merge exit gives, so no whole-field write goes and the span keeps its one key.
test('both typing in one span, no split: no write but the span patch, one span', async () => {
  server = new Server({title: 'Save flow', ptBody: [blk('a', 'Above'), blk('b1', 'Start text'), blk('c', 'Below')]})
  const page = await open('sameSpan')
  let reads = 0
  const fetch = server.fetch.bind(server)
  server.fetch = async (p: string, url: string, init: {body?: string}) => (url.includes('/v1/data/history/') && reads++, fetch(p, url, init))
  for (let i = 0; i < 3; i++) {
    // Their key at the span's start lands first (its frame not here yet), then this page's at its end.
    server.theirs('ptBody', (now) => (now as Block[]).map((b) => (b._key === 'b1' ? blk('b1', `Q${b.children[0]!.text}`) : b)))
    const now = (page.held().ptBody as Block[])[1]!.children[0]!.text
    page.type('b1', now, `${now}x`)
    await page.drain()
    for (const d of server.history) page.frame(d)
    await page.drain()
  }
  assert.deepEqual(texts(server.doc.ptBody), ['Above', 'QQQStart textxxx', 'Below'])
  assert.deepEqual(texts(page.held().ptBody), texts(server.doc.ptBody))
  assert.equal((server.doc.ptBody as Block[])[1]!.children.length, 1, 'one span')
  assert.equal(server.whole.get('ptBody') ?? 0, 0, 'no whole-field write')
  if (process.env.FLOW_LOG) console.log(`three span saves: ${reads} history reads`)
  assert.ok(reads <= 1, `at most one history read per three saves, got ${reads}`)
})

// A batch with a span patch refused 422: Barkpark over its diffMatchPatch limits answers
// validation_failed with no findings, and the text goes again as a set, once. A schema's refusal
// (validation_failed with findings) is no such thing: it is said, not sent again as a set.
// 'huge': findings past 8,000 characters (lib/edits.ts findingsText) are still whole JSON, still read.
for (const findings of [true, 'huge', false] as const)
  test(`a span patch refused 422 validation_failed ${findings === 'huge' ? 'with findings over 8,000 characters: still read, never sent again as a set' : findings ? 'with findings: refused in the schema\'s words, never sent again as a set' : 'with no findings (over the patch limits): sent again as a set'}`, async () => {
    server = new Server({title: 'Save flow', ptBody: [blk('a', 'Above'), blk('b1', 'Start text'), blk('c', 'Below')]})
    const page = await open(`span422${findings}`)
    const sent: string[] = []
    const fetch = server.fetch.bind(server)
    server.fetch = async (p: string, url: string, init: {body?: string}) => {
      // Only this page's writes: an earlier test's page may still have a timer of its own.
      if (p !== `?page=${page.name}` || url.includes('/v1/data/history/') || url.includes('/v1/data/revision/')) return fetch(p, url, init)
      const dmp = /diffMatchPatch/.test(init.body ?? '')
      sent.push(dmp ? 'dmp' : 'set')
      if (!dmp) return fetch(p, url, init)
      const big = Array.from({length: 60}, (_, i) => ({path: '/ptBody', code: 'max_length', params: {max: i}, message: `"Too long" ${'x'.repeat(400)}`}))
      return answer(422, findings === 'huge'
        ? {error: {code: 'validation_failed', message: 'm'.repeat(2000), findings: big}}
        : findings
        ? {error: {code: 'validation_failed', message: 'invalid', findings: [{path: '/ptBody', code: 'required', params: {}, message: 'Required'}]}}
        : {error: {code: 'validation_failed', message: 'a patch names over 32 diffMatchPatch paths', details: {diffMatchPatch: ['too many']}}})
    }
    page.type('b1', 'Start text', 'Start textx')
    page.E.flush(page.qc, ID)
    await Promise.race([page.E.whenSaved(ID), tick(1500)])
    await tick(2400) // no 2 s retry either
    if (findings) {
      assert.deepEqual(sent, ['dmp'], 'one call: the span patch, no set after it')
      assert.equal(page.E.saveStateOf(ID), 'refused')
      assert.deepEqual(texts(server.doc.ptBody), ['Above', 'Start text', 'Below'], 'nothing written')
      assert.deepEqual(texts(page.held().ptBody), ['Above', 'Start textx', 'Below'], 'the value kept')
    } else {
      assert.deepEqual(sent, ['dmp', 'set'])
      assert.deepEqual(texts(server.doc.ptBody), ['Above', 'Start textx', 'Below'])
    }
  })

// Two typing in one span, this page's typing going on while its save is out and the other's
// words land first (portable-text.spec "two editors typing in one block at once").
for (const frameFirst of [false, true])
  test(`both typing in one span, typing on while the save is out${frameFirst ? ', their frame here first' : ''}: every word once, in place`, async () => {
    server = new Server({title: 'Save flow', ptBody: [blk('a', 'Above'), blk('b1', 'Pour slowly'), blk('c', 'Below')]})
    const page = await open(`sameSpanOn${frameFirst}`)
    const now = () => (page.held().ptBody as Block[])[1]!.children[0]!.text
    const add = (w: string) => page.type('b1', now(), `${now()}${w}`)
    const mine = [' from', ' a', ' height', ' up']
    const theirs = [' gently', ' and', ' so']
    for (let i = 0; i < 4; i++) {
      server.faults.push('hold')
      add(mine[i]!)
      page.E.flush(page.qc, ID)
      await server.held()
      if (i < 3) {
        // Their word after "Pour …" (where their caret is), as Barkpark merges their span patch.
        const d = server.theirs('ptBody', (v) => (v as Block[]).map((b) => (b._key === 'b1' ? blk('b1', b.children[0]!.text.replace(/^(Pour(?: \w+)*?)( slowly)/, `$1${theirs[i]}$2`)) : b)))
        if (frameFirst) page.frame(d)
      }
      if (i % 2 === 0) add('!')
      server.release()
      await page.drain()
      for (const d of server.history) page.frame(d)
      await page.drain()
    }
    const stored = texts(server.doc.ptBody)
    if (process.env.FLOW_LOG) console.log(J({stored, held: texts(page.held().ptBody)}))
    assert.equal(stored[1], 'Pour gently and so slowly from! a height! up')
    assert.deepEqual(texts(page.held().ptBody), stored)
    assert.equal(server.whole.get('ptBody') ?? 0, 0, 'no whole-field write')
  })
  // The answer to a patch is never written back whole for the order of words two typed at one
  // spot (Barkpark's patch and the merge order them differently; both are right), nor merged
  // from a revision the patch did not land on (a history that leaves one out).
  for (const listed of [undefined, (d: Doc) => d._rev !== 'r3'])
    test(`both typing at the end of one span${listed ? ', the revision before not in the history' : ''}: the span patch's answer stands (no whole write) unless a letter in it is lost, doubled or in another block, and only then does the field go whole`, async () => {
      server = new Server({title: 'Save flow', ptBody: [blk('a', 'Above'), blk('b1', 'Pour slowly'), blk('c', 'Below')]})
      server.listed = listed
      const page = await open(`atEnd${!!listed}`)
      const now = () => (page.held().ptBody as Block[])[1]!.children[0]!.text
      server.faults.push('hold')
      page.type('b1', now(), 'Pour slowly gently')
      page.E.flush(page.qc, ID)
      await server.held()
      // Theirs at the same spot, two keys, each its own revision (r2, r3), before this page's patch.
      const at = (w: string) => server.theirs('ptBody', (v) => (v as Block[]).map((b) => (b._key === 'b1' ? blk('b1', `${b.children[0]!.text}${w}`) : b)))
      // One key of theirs, or two with the one just before this patch left out of the history.
      if (listed) at(' so')
      at(' and')
      server.release()
      await page.drain()
      for (const d of server.history) page.frame(d)
      await page.drain()
      const stored = texts(server.doc.ptBody)[1]!
      if (process.env.FLOW_LOG) console.log(J({stored, held: texts(page.held().ptBody), whole: [...server.whole]}))
      for (const w of ['gently', 'and', ...(listed ? ['so'] : []), 'slowly']) assert.equal(stored.split(w).length - 1, 1, `${w} once in ${stored}`)
      assert.equal(server.whole.get('ptBody') ?? 0, 0, 'no whole-field write')
      assert.deepEqual(texts(page.held().ptBody), texts(server.doc.ptBody))
    })

// task-2c01c385ce7b51d0: this page pastes into a block and reloads while that save is out (refused,
// its answer lost, or still on its way); the other editor pastes into the same block meanwhile.
// After the reload, the kept edits come back: both pastes are stored once each, and the page shows it.
for (const mine of ['paragraphs', 'line'] as const)
for (const fault of ['500', 'lost', 'hold'] as const)
  // A line kept at the block's key whose save never landed (500, hold): their paste split the
  // block after "Start " with their own text at the cut, the same shape as a new paragraph of
  // theirs ending in the block's text. Where the line goes cannot be told: their blocks stay as
  // they are, and the line is not put back (lib/kept-stands.ts).
  test(`a paste kept while this page reloads mid-save (${mine}, ${fault}), the other pasting into the same block: ${mine === 'line' && fault !== 'lost' ? 'their paste stays as it is, the line cannot be told a place' : 'both pastes once'}`, async () => {
    server = new Server({title: 'Save flow', ptBody: [blk('a', 'Above'), blk('b1', 'Start text'), blk('c', 'Below')]})
    const name = `pasteReload${mine}${fault}`
    const page = await open(name)
    page.E.setKeepScope('s')
    const drawn = page.held().ptBody as Block[]
    server.faults.push(fault)
    // Paragraphs at the block's start (the field goes whole), or a line at its end (the block by its key).
    if (mine === 'paragraphs') page.save(drawn, paste(drawn))
    else {
      const from = drawn[1]!
      const line = blk('b1', 'Start text one two three')
      page.E.edit(page.qc, page.held() as never, 'ptBody[_key=="b1"]', (now: unknown) => mergeBlock(from, line, now) ?? line)
    }
    await (fault === 'hold' ? server.held() : tick(250)) // kept in this browser (KEEP_GAP_MS)
    if (fault === 'hold') await tick(250)
    // The other editor's paste: "QQ¶rr " after "Start ", splitting that block.
    server.theirs('ptBody', (now) => (now as Block[]).flatMap((b) => (b.children[0]!.text.includes('Start ') ? [blk(b._key, b.children[0]!.text.replace(/Start .*/, 'Start QQ')), blk('r', `rr ${b.children[0]!.text.replace(/.*Start /, '')}`)] : [b])))
    server.gone.add(`?page=${name}`)
    if (fault === 'hold') server.release()
    await tick(20)
    const next = await open(`${name}2`)
    next.E.setKeepScope('s')
    const got = await next.E.recoverPending(next.qc, next.held() as never)
    const done = got && 'ask' in got ? next.E.restorePending(next.qc, next.held() as never, got.ask) : null
    await next.drain()
    for (const d of server.history) next.frame(d)
    await next.drain()
    const stored = texts(server.doc.ptBody)
    if (process.env.FLOW_LOG) console.log(name, J({got: got && Object.keys(got), stored, held: texts(next.held().ptBody)}))
    const all = stored.join('|')
    if (mine === 'line' && fault !== 'lost') {
      assert.deepEqual(stored, ['Above', 'Start QQ', 'rr text', 'Below'])
      // Not placed, so still kept and offered (the lead's condition).
      assert.deepEqual(done?.left?.fields.map(([f]) => f), ['ptBody[_key=="b1"]'], 'the card stays up for it')
      assert.ok([...idb.values()].some((p) => (p as {fields?: [string, unknown][]}).fields?.some(([f]) => f === 'ptBody[_key=="b1"]')), 'the kept line is still in the store')
    }
    else for (const w of ['Above', ...(mine === 'paragraphs' ? ['XX', 'yy', 'zz'] : ['one two three']), 'QQ', 'rr', 'Start', 'text', 'Below']) assert.equal(all.split(w).length - 1, 1, `"${w}" once in ${J(stored)}`)
    assert.deepEqual(texts(next.held().ptBody), stored, 'the page shows what is stored')
    server.gone.add(`?page=${name}2`)
  })

// As the browser does it: the other pastes paragraphs at the block's start. The block's key
// stays on the first piece ("x"), a middle paragraph holds none of its letters ("y"), and the
// block's text goes on in a new block ("zStart text"). This page's line kept at the key goes
// back at the end of that text, not after "x".
for (const fault of ['500', 'lost', 'hold'] as const)
  test(`a line kept while this page reloads mid-save (${fault}), the other pasting paragraphs at the block's start: the line goes back after the block's text`, async () => {
    server = new Server({title: 'Save flow', ptBody: [blk('a', 'Above'), blk('b1', 'Start text'), blk('c', 'Below')]})
    const name = `pasteReloadStart${fault}`
    const page = await open(name)
    page.E.setKeepScope('s')
    const drawn = page.held().ptBody as Block[]
    server.faults.push(fault)
    const line = blk('b1', 'Start text one two three')
    page.E.edit(page.qc, page.held() as never, 'ptBody[_key=="b1"]', (now: unknown) => mergeBlock(drawn[1]!, line, now) ?? line)
    await (fault === 'hold' ? server.held() : tick(250))
    if (fault === 'hold') await tick(250)
    server.theirs('ptBody', (now) => (now as Block[]).flatMap((b) => (b._key === 'b1' ? [blk('b1', 'x'), blk('ny', 'y'), blk('nz', `z${b.children[0]!.text}`)] : [b])))
    server.gone.add(`?page=${name}`)
    if (fault === 'hold') server.release()
    await tick(20)
    const next = await open(`${name}2`)
    next.E.setKeepScope('s')
    const got = await next.E.recoverPending(next.qc, next.held() as never)
    if (got && 'ask' in got) next.E.restorePending(next.qc, next.held() as never, got.ask)
    await next.drain()
    for (const d of server.history) next.frame(d)
    await next.drain()
    assert.deepEqual(texts(server.doc.ptBody), ['Above', 'x', 'y', 'zStart text one two three', 'Below'])
    assert.deepEqual(texts(next.held().ptBody), texts(server.doc.ptBody), 'the page shows what is stored')
    server.gone.add(`?page=${name}2`)
  })

// A paragraph that was there when the line was kept is never part of its run (task-2c01c385ce7b51d0
// review, C12): they rewrite the block, so this page's deletion of "cat " cannot be told a place
// and everything stays as they have it: "A dog", and "my cat is here" keeps its "cat".
for (const fault of ['500', 'lost'] as const)
  test(`a deletion kept while this page reloads mid-save (${fault}), the other rewriting the block: a later paragraph sharing the word keeps it`, async () => {
    server = new Server({title: 'Save flow', ptBody: [blk('a', 'Above'), blk('b1', 'the cat sat'), blk('c', 'my cat is here')]})
    const name = `keptDeletion${fault}`
    const page = await open(name)
    page.E.setKeepScope('s')
    const drawn = page.held().ptBody as Block[]
    server.faults.push(fault)
    const line = blk('b1', 'the sat')
    page.E.edit(page.qc, page.held() as never, 'ptBody[_key=="b1"]', (now: unknown) => mergeBlock(drawn[1]!, line, now) ?? line)
    await tick(250)
    server.theirs('ptBody', (now) => (now as Block[]).map((b) => (b._key === 'b1' ? blk('b1', 'A dog') : b)))
    server.gone.add(`?page=${name}`)
    await tick(20)
    const next = await open(`${name}2`)
    next.E.setKeepScope('s')
    const got = await next.E.recoverPending(next.qc, next.held() as never)
    assert.ok(got && 'ask' in got, 'asked')
    next.E.restorePending(next.qc, next.held() as never, got.ask)
    await next.drain()
    for (const d of server.history) next.frame(d)
    await next.drain()
    const stored = texts(server.doc.ptBody)
    // Cannot be told (their rewrite took the run it deleted): their text stays as it is.
    assert.deepEqual(stored, ['Above', 'A dog', 'my cat is here'])
    assert.deepEqual(texts(next.held().ptBody), stored, 'the page shows what is stored')
    server.gone.add(`?page=${name}2`)
  })

// #1318 review (verdict2): a kept edit whose result already stands on the server (it landed, the
// beacon or the save whose answer was lost; they edited on top) is done on Restore: nothing
// written, the card gone, nothing kept for it. Only a block edit that cannot be told stays kept.
for (const [name, fault, field, base, mine, theirs, kept] of [
  ['T1 a title that landed, their words added after it', 'lost', 'title', 'Save flow', 'Saved flow', 'Saved flow, by them', false],
  ['T3 a deletion that landed, their words added after it', 'lost', 'ptBody[_key=="b"]', 'the cat sat', 'the sat', 'the sat down', false],
  ['T3 against: they cut into the run it deletes, it never landed', '500', 'ptBody[_key=="b"]', 'the cat sat', 'the sat', 'the ca sat down', true],
  // verdict3: their word at the spot of mine, starting with it or holding it, is not mine landed.
  ['1b mine " now" never landed, theirs " nowhere"', '500', 'ptBody[_key=="b"]', 'go home', 'go home now', 'go home nowhere', true],
  ['5d mine never landed, they retyped it with a word inside', '500', 'ptBody[_key=="b"]', 'go', 'go home now', 'go home right now', true],
] as const)
  test(`a kept edit on Restore (${name}): ${kept ? 'cannot be told, still kept and offered' : 'done, nothing kept'}`, async () => {
    const block = field !== 'title'
    server = new Server({title: block ? 'Save flow' : base, ptBody: [blk('b', block ? base : 'Start text')]})
    const id = name.split(' ')[0] + fault
    const page = await open(`stands${id}`)
    page.E.setKeepScope('s')
    server.faults.push(fault)
    const value = block ? blk('b', mine) : mine
    if (block) {
      const drawn = (page.held().ptBody as Block[])[0]!
      page.E.edit(page.qc, page.held() as never, field, (v: unknown) => mergeBlock(drawn, value as Block, v) ?? value)
    } else page.E.edit(page.qc, page.held() as never, field, mine)
    await tick(250) // kept in this browser (KEEP_GAP_MS), and sent
    server.gone.add(`?page=stands${id}`)
    server.theirs(block ? 'ptBody' : 'title', () => (block ? [blk('b', theirs)] : theirs))
    const before = clone(server.doc)
    await tick(20)
    const next = await open(`stands${id}2`)
    next.E.setKeepScope('s')
    const got = await next.E.recoverPending(next.qc, next.held() as never)
    assert.ok(got && 'ask' in got, 'offered')
    const done = next.E.restorePending(next.qc, next.held() as never, got.ask)
    await next.drain()
    await tick(20)
    assert.deepEqual(server.doc.title, before.title, 'their title as it is')
    assert.deepEqual(server.doc.ptBody, before.ptBody, 'their blocks as they are')
    const inStore = [...idb.values()].some((p) => (p as {fields?: [string, unknown][]}).fields?.some(([f]) => f === field))
    if (kept) {
      assert.deepEqual(done?.left?.fields.map(([f]) => f), [field], 'the card stays up for it')
      assert.ok(inStore, 'the kept edit is still in the store')
      server.gone.add(`?page=stands${id}2`)
      const again = await open(`stands${id}3`)
      again.E.setKeepScope('s')
      const offered = await again.E.recoverPending(again.qc, again.held() as never)
      assert.ok(offered && 'ask' in offered && offered.ask.fields.some(([f]) => f === field), 'offered again after a reload')
      server.gone.add(`?page=stands${id}3`)
    } else {
      assert.equal(done?.left ?? null, null, 'the card goes')
      assert.ok(!inStore, 'nothing kept for it')
    }
    server.gone.add(`?page=stands${id}2`)
  })

// The lead's condition on the cannot-tell rule (task-2c01c385ce7b51d0): when a kept block's edit
// cannot be told a place, Restore writes nothing, and the edit stays kept and offered: the entry
// stays in this browser's store, and the card stays up for it (task-28470f0d0ace566c says why).
const img = (key: string) => ({_type: 'image', _key: key})
for (const [name, base, mine, now, old] of [
  ['K8 both typed at the same spot', 'ab cd', 'ab Y cd', [blk('b', 'ab X cd')], ['b']],
  ['K9 their Enter at the insertion point', 'Start text', 'Start big text', [blk('b', 'Start '), blk('r', 'text')], ['b']],
  ['K13 they deleted part of the deleted run', 'one two three', 'one three', [blk('b', 'one tw three')], ['b']],
  ['K14 their Enter and their typing in the second piece', 'Start text', 'Start text one', [blk('b', 'Start'), blk('r', 'XX text')], ['b']],
  ['K16 they emptied it', 'Start text', 'Start text!', [blk('b', '')], ['b']],
  ['C1 their base block moved past an older one', 'Start text', 'Start text one two three', [blk('b', 'Start'), blk('c', 'Below'), blk('n', 'text')], ['b', 'c']],
  ['C2 they emptied it, later paragraphs share its letters', 'Start text', 'Start text one two three', [blk('a', 'Above'), blk('b', ''), blk('c', 'Stars at night'), blk('d', 'Extra text here')], ['a', 'b', 'c', 'd']],
  ['C3 they shortened it to "H"', 'Hello world', 'Hello big world', [blk('b', 'H'), blk('c', 'Other people'), blk('d', 'wonder world')], ['b', 'c', 'd']],
  ['C4 an image between the pieces', 'Start text', 'Start text one two three', [blk('b', 'x'), img('i'), blk('nz', 'zStart text'), blk('c', 'Below')], ['b', 'c']],
  ['C8 they shortened it and pasted a NEW quote of it', 'Start text', 'Start text one', [blk('b', 'Start'), blk('c', 'Quote: Start text')], ['b']],
  ['C9 a one-letter block replaced', 'a', 'ab', [blk('b', 'x'), blk('c', 'alpha'), blk('d', 'gamma a')], ['b', 'c', 'd']],
  ['K4 an older block between the new pieces', 'Start text', 'Start text one', [blk('b', 'x'), blk('c', 'Below'), blk('nz', 'zStart text')], ['b', 'c']],
  ['C10 a deletion across their Enter', 'one two three', 'one three', [blk('b', 'one tw'), blk('r', 'o three')], ['b']],
  ['C12 they rewrote it to "A dog"', 'the cat sat', 'the sat', [blk('b', 'A dog'), blk('d', 'my cat is here')], ['b', 'd']],
  ['K1 their NEW paragraph holds the deleted word', 'the cat sat', 'the sat', [blk('b', 'A dog'), blk('d', 'my cat is here')], ['b']],
  ['K2 their NEW paragraph ends in the appended-to text', 'Start text', 'Start text!', [blk('b', 'Start'), blk('d', 'Last para with text')], ['b']],
] as [string, string, string, {_key: string}[], string[]][])
  test(`a kept block that cannot be told a place on Restore (${name}): nothing written, the edit still kept and offered`, async () => {
    // The field when the edit was made: the block, and the blocks of now that were there then.
    server = new Server({title: 'Save flow', ptBody: now.filter((b) => old.includes(b._key)).map((b) => (b._key === 'b' ? blk('b', base) : b))})
    const page = await open(`untold${name.split(' ')[0]}`)
    page.E.setKeepScope('s')
    const drawn = (page.held().ptBody as Block[]).find((b) => b._key === 'b')!
    server.faults.push('500')
    const line = blk('b', mine)
    page.E.edit(page.qc, page.held() as never, 'ptBody[_key=="b"]', (v: unknown) => mergeBlock(drawn, line, v) ?? line)
    await tick(250) // kept in this browser (KEEP_GAP_MS)
    server.theirs('ptBody', () => clone(now))
    server.gone.add(`?page=untold${name.split(' ')[0]}`)
    await tick(20)
    const next = await open(`untold${name.split(' ')[0]}2`)
    next.E.setKeepScope('s')
    const got = await next.E.recoverPending(next.qc, next.held() as never)
    assert.ok(got && 'ask' in got, 'offered')
    const done = next.E.restorePending(next.qc, next.held() as never, got.ask)
    await next.drain()
    await tick(20)
    assert.deepEqual(server.doc.ptBody, now, 'their blocks byte-equal')
    assert.deepEqual(done?.left?.fields.map(([f]) => f), ['ptBody[_key=="b"]'], 'the card stays up for it')
    // task-28470f0d0ace566c: the card says it could not be put back, and shows the text to copy.
    assert.deepEqual(done?.left?.untold, ['ptBody[_key=="b"]'], 'marked: could not be put back')
    assert.equal(keptText(done!.left!.fields[0]![1]), mine, 'the kept text, as typed')
    const stored = [...idb.values()].some((p) => (p as {fields?: [string, unknown][]}).fields?.some(([f, v]) => f === 'ptBody[_key=="b"]' && J(v) === J(line)))
    assert.ok(stored, 'the kept edit is still in the store')
    server.gone.add(`?page=untold${name.split(' ')[0]}2`)
  })

// #1320 review: a cannot-tell block and a refused (read-only) field kept in one entry. The card
// shows the block only, so its Discard drops the block only: the title's kept edit stays stored
// and is offered again on the next load (the lead's ruling).
test('a cannot-tell card kept with a refused field: Discard drops only what the card shows, the refused edit stays kept', async () => {
  idb.clear()
  server = new Server({title: 'Save flow', ptBody: [blk('a', 'Above'), blk('b', 'the cat sat'), blk('c', 'Below')]})
  const page = await open('mixDiscard')
  page.E.setKeepScope('s')
  const drawn = (page.held().ptBody as Block[])[1]!
  server.faults.push('500', '500', '500')
  page.E.edit(page.qc, page.held() as never, 'title', 'My title')
  const line = blk('b', 'the sat')
  page.E.edit(page.qc, page.held() as never, 'ptBody[_key=="b"]', (v: unknown) => mergeBlock(drawn, line, v) ?? line)
  await tick(250) // kept in this browser (KEEP_GAP_MS)
  server.theirs('ptBody', (now) => (now as Block[]).map((b) => (b._key === 'b' ? blk('b', 'A dog') : b)))
  server.gone.add('?page=mixDiscard')
  await tick(20)
  const next = await open('mixDiscard2')
  next.E.setKeepScope('s')
  // The title is read-only for this person now (a field rule), as a pane would say.
  const DL: typeof import('./doc-lock.ts') = await import(`./doc-lock.ts?page=${'mixDiscard2'}`)
  const holder = {}
  DL.showDoc(ID, holder, false, {readOnly: (p: string) => p === 'title', canvas: false, refused: () => {}})
  const kept = () => [...idb.values()].flatMap((p) => ((p as {fields?: [string, unknown][]}).fields ?? []).map(([f]) => f)).sort()
  try {
    const got = await next.E.recoverPending(next.qc, next.held() as never)
    assert.ok(got && 'ask' in got, 'offered')
    const done = next.E.restorePending(next.qc, next.held() as never, got.ask)
    await next.drain()
    await tick(20)
    assert.deepEqual(done?.refused, ['title'])
    assert.deepEqual(done?.left?.fields.map(([f]) => f), ['ptBody[_key=="b"]'], 'the card shows the block only')
    assert.deepEqual(kept(), ['ptBody[_key=="b"]', 'title'])
    next.E.discardPending(done!.left!)
    await tick(20)
    assert.deepEqual(kept(), ['title'], 'the refused title stays kept')
  } finally {
    DL.hideDoc(ID, holder)
    server.gone.add('?page=mixDiscard2')
  }
  const again = await open('mixDiscard3')
  again.E.setKeepScope('s')
  const offered = await again.E.recoverPending(again.qc, again.held() as never)
  assert.ok(offered && 'ask' in offered, 'offered again on the next load')
  assert.deepEqual(offered.ask.fields.map(([f]) => f), ['title'])
  assert.equal(server.doc.title, 'Save flow', 'nothing written')
  assert.deepEqual(texts(server.doc.ptBody), ['Above', 'A dog', 'Below'])
  server.gone.add('?page=mixDiscard3')
})

test('undo passes a refused step on the next press and can still undo it once the field is editable', async (t) => {
  server = new Server({title: 'Original title', subtitle: 'Original subtitle', stage: 'draft'})
  const page = await open('undoReadOnly')
  const {showDoc, hideDoc}: typeof import('./doc-lock.ts') = await import(`./doc-lock.ts?page=${page.name}`)
  const holder = {}
  const refused: string[] = []
  showDoc(ID, holder, false, {
    readOnly: (path) => path === 'title' && page.held().stage === 'done',
    canvas: false,
    refused: (path) => refused.push(path),
  })
  t.after(() => {
    hideDoc(ID, holder)
    page.E.forgetEdits()
  })
  const undo = () => page.E.undo(page.qc, ID)

  page.E.edit(page.qc, page.held() as never, 'subtitle', 'My subtitle')
  page.E.edit(page.qc, page.held() as never, 'title', 'My title')
  await page.drain()
  page.frame(server.theirs('stage', () => 'done'))

  assert.equal(undo(), undefined, 'the newest edit is refused')
  assert.deepEqual(refused, ['title'], 'the pane was told which field was refused')
  assert.equal(page.held().title, 'My title')
  assert.equal(page.held().subtitle, 'My subtitle', 'the first press only reports the refusal')

  assert.equal(undo(), 'subtitle', 'the next press undoes the earlier edit')
  await page.drain()
  assert.equal(server.doc.subtitle, 'Original subtitle')
  assert.equal(server.doc.title, 'My title', 'the read-only field was never written by undo')
  assert.equal(undo(), undefined, 'there are no older edits left')
  assert.deepEqual(refused, ['title'], 'passing the retained step does not repeat the refusal')

  page.frame(server.theirs('stage', () => 'draft'))
  assert.equal(undo(), 'title', 'the refused step was kept')
  await page.drain()
  assert.equal(server.doc.title, 'Original title')
})

async function openHistory(t: TestContext, name: string, fields: Record<string, unknown>, readOnly: FieldLock['readOnly']) {
  server = new Server(fields)
  const page = await open(name)
  const {showDoc, hideDoc}: typeof import('./doc-lock.ts') = await import(`./doc-lock.ts?page=${page.name}`)
  const holder = {}
  const refused: string[] = []
  showDoc(ID, holder, false, {readOnly, canvas: false, refused: (path) => refused.push(path)})
  t.after(() => {
    hideDoc(ID, holder)
    page.E.forgetEdits()
  })
  return {
    ...page,
    refused,
    edit: (path: string, value: unknown) => page.E.edit(page.qc, page.held() as never, path, value),
    undo: () => page.E.undo(page.qc, ID),
    redo: () => page.E.undo(page.qc, ID, false),
  }
}

for (const back of [true, false]) {
  const direction = back ? 'undo' : 'redo'
  test(`${direction} passes separate edits to the same read-only field and keeps both in order`, async (t) => {
    t.mock.timers.enable({apis: ['Date'], now: Date.now()})
    let locked = false
    const page = await openHistory(t, `${direction}SameLockedField`, {priority: 0, subtitle: 'Original'}, (path) => locked && path === 'priority')
    const move = back ? page.undo : page.redo

    if (back) page.edit('subtitle', 'Edited')
    page.edit('priority', 1)
    t.mock.timers.tick(601)
    page.edit('priority', 2)
    if (!back) page.edit('subtitle', 'Edited')
    await page.drain()
    if (!back) {
      for (const field of ['subtitle', 'priority', 'priority']) assert.equal(page.undo(), field)
      await page.drain()
    }

    locked = true
    assert.equal(move(), undefined, 'the first press reports the refusal')
    assert.equal(move(), 'subtitle', 'the next press reaches the independent edit')
    assert.equal(move(), undefined, 'all remaining steps are blocked')
    assert.deepEqual(page.refused, ['priority'])
    await page.drain()
    assert.equal(server.doc.subtitle, back ? 'Original' : 'Edited')
    assert.equal(server.doc.priority, back ? 2 : 0)

    locked = false
    for (const priority of [1, back ? 0 : 2]) {
      assert.equal(move(), 'priority')
      await page.drain()
      assert.equal(server.doc.priority, priority)
    }
    assert.equal(move(), undefined)
  })
}

test('undo passes distant text edits to the same read-only field with one refusal', async (t) => {
  t.mock.timers.enable({apis: ['Date'], now: Date.now()})
  let locked = false
  const original = 'Opening line. ' + 'Middle of the article. '.repeat(12) + 'Closing line.'
  const first = `New opening. ${original}`
  const second = `${first} New closing.`
  const page = await openHistory(t, 'undoDistantLockedText', {title: original, subtitle: 'Original'}, (path) => locked && path === 'title')
  page.edit('subtitle', 'Edited')
  page.edit('title', first)
  t.mock.timers.tick(601)
  page.edit('title', second)
  await page.drain()

  locked = true
  assert.equal(page.undo(), undefined)
  const passed = page.undo()
  assert.deepEqual(page.refused, ['title'])
  assert.equal(passed, 'subtitle')
  assert.equal(page.held().title, second)
  assert.equal(page.held().subtitle, 'Original')

  locked = false
  assert.equal(page.undo(), 'title')
  assert.equal(page.held().title, first)
  assert.equal(page.undo(), 'title')
  await page.drain()
  assert.equal(server.doc.title, original)
})

test('undo keeps a refused parent edit ahead of an editable child step', async (t) => {
  let locked = false
  const initial = {open: 0, locked: 0}
  const childEdited = {...initial, open: 1}
  const parentEdited = {...childEdited, locked: 1}
  const page = await openHistory(t, 'undoRefusedParent', {seo: initial, subtitle: 'Original'},
    (path, next) => locked && (path === 'seo.locked' || (path === 'seo' && getPath(next?.value, 'locked') === 0)))
  page.edit('subtitle', 'Edited')
  page.edit('seo.open', childEdited.open)
  page.edit('seo', parentEdited)
  await page.drain()

  locked = true
  assert.equal(page.undo(), undefined, 'undoing the parent would change its locked child')
  assert.deepEqual(page.refused, ['seo'])
  assert.equal(page.undo(), 'subtitle')
  assert.deepEqual(page.held().seo, parentEdited)

  locked = false
  assert.equal(page.undo(), 'seo')
  assert.deepEqual(page.held().seo, childEdited)
  assert.equal(page.undo(), 'seo.open')
  await page.drain()
  assert.deepEqual(server.doc.seo, initial)
})

test('undo keeps a refused child, its earlier parent and the parent’s earlier child in order', async (t) => {
  let locked = false
  const initial = {open: 0, locked: 0, tag: 0}
  const openEdited = {...initial, open: 1}
  const parentEdited = {...openEdited, tag: 1}
  const lockedEdited = {...parentEdited, locked: 1}
  const page = await openHistory(t, 'undoRefusedChild', {seo: initial, subtitle: 'Original'}, (path) => locked && path === 'seo.locked')
  page.edit('subtitle', 'Edited')
  page.edit('seo.open', openEdited.open)
  page.edit('seo', parentEdited)
  page.edit('seo.locked', lockedEdited.locked)
  await page.drain()

  locked = true
  assert.equal(page.undo(), undefined)
  assert.deepEqual(page.refused, ['seo.locked'])
  assert.equal(page.undo(), 'subtitle', 'the skipped parent also keeps its earlier child in place')
  assert.deepEqual(page.held().seo, lockedEdited)

  locked = false
  assert.equal(page.undo(), 'seo.locked')
  assert.deepEqual(page.held().seo, parentEdited)
  assert.equal(page.undo(), 'seo')
  assert.deepEqual(page.held().seo, openEdited)
  assert.equal(page.undo(), 'seo.open')
  await page.drain()
  assert.deepEqual(server.doc.seo, initial)
})

test('undo announces a fresh refusal when an unlocked edit joined the refused group', async (t) => {
  t.mock.timers.enable({apis: ['Date'], now: Date.now()})
  let locked = false
  const page = await openHistory(t, 'undoGroupedRefusal', {title: 'Original title', subtitle: 'Original'}, (path) => locked && path === 'title')
  page.edit('subtitle', 'Edited')
  page.edit('title', 'First title')
  await page.drain()

  locked = true
  assert.equal(page.undo(), undefined)
  assert.deepEqual(page.refused, ['title'])

  locked = false
  t.mock.timers.tick(100)
  assert.notEqual(page.edit('title', 'Second title'), false)
  await page.drain()
  locked = true
  assert.equal(page.undo(), undefined, 'the first press after grouping reports the new refusal')
  assert.deepEqual(page.refused, ['title', 'title'])
  assert.equal(page.held().subtitle, 'Edited')
  assert.equal(page.undo(), 'subtitle')

  locked = false
  assert.equal(page.undo(), 'title', 'both edits are in a single group')
  await page.drain()
  assert.equal(server.doc.title, 'Original title')
  assert.equal(page.undo(), undefined)
})

test('Keep mine leaves a newly read-only field clashed and saves it once editable', async () => {
  const mine = 'My new headline'
  const theirs = 'An entirely different story'
  server = new Server({title: 'The original title'})
  const page = await open('keepMineReadOnly')
  const DL: typeof import('./doc-lock.ts') = await import(`./doc-lock.ts?page=${page.name}`)
  const holder = {}
  const refused: string[] = []
  let readOnly = false
  DL.showDoc(ID, holder, false, {readOnly: (path) => readOnly && path === 'title', canvas: false, refused: (path) => refused.push(path)})
  try {
    server.faults.push('hold')
    page.E.edit(page.qc, page.held() as never, 'title', mine)
    await server.held()
    page.frame(server.theirs('title', () => theirs))
    server.release()
    await tick()
    assert.equal(page.E.saveStateOf(ID), 'refused', 'the concurrent rewrite made a clash')

    readOnly = true
    page.E.settleClash(page.qc, ID, 'title', 'mine')
    page.E.flush(page.qc, ID)
    await tick()
    assert.equal(server.doc.title, theirs, 'Keep mine sent no write to the read-only field')
    assert.equal(page.E.saveStateOf(ID), 'refused', 'the clash stayed open')
    assert.deepEqual(refused, ['title'], 'the pane was told which field was refused')

    readOnly = false
    page.E.settleClash(page.qc, ID, 'title', 'mine')
    await page.drain()
    assert.equal(server.doc.title, mine)
  } finally {
    server.release()
    DL.hideDoc(ID, holder)
    server.gone.add(`?page=${page.name}`)
  }
})

test('recoverPending keeps refused edits before dropping old entries', async (t) => {
  server = new Server({title: 'Original title', subtitle: 'Original subtitle'})
  const page = await open('keepFirst')
  const scope = 'keep-first'
  page.E.setKeepScope(scope)
  const DL: typeof import('./doc-lock.ts') = await import(`./doc-lock.ts?page=${page.name}`)
  const {pendingKey} = await import('./pending-edits.ts')
  const older: Pending = {at: 1, type: 'post', rev: server.doc._rev, fields: [['title', 'My kept title']], base: [['title', server.doc.title]], tab: 'old'}
  const newer: Pending = {at: 2, type: 'post', rev: server.doc._rev, fields: [['subtitle', 'My kept subtitle']], base: [['subtitle', server.doc.subtitle]], tab: 'new'}
  const oldKey = pendingKey(`${scope}|${ID}`, older.tab)
  const keptKey = pendingKey(`${scope}|${ID}`, newer.tab)
  idb.set(oldKey, older)
  idb.set(keptKey, newer)

  // Hold the replacement until IndexedDB reports success. The refused title lives only in the old entry until then.
  const put = store.put
  let completePut: (() => void) | undefined
  t.mock.method(store, 'put', (value: unknown, key: string) => {
    if (key !== keptKey) return put(value, key)
    const tx = activeTx
    const request: ReturnType<typeof put> = {}
    completePut = () => {
      idb.set(key, structuredClone(value))
      request.onsuccess?.()
      tx?.oncomplete?.()
    }
    return request
  })

  const holder = {}
  DL.showDoc(ID, holder, false, {readOnly: (path) => path === 'title', canvas: false, refused: () => {}})
  try {
    try {
      assert.deepEqual(await page.E.recoverPending(page.qc, page.held() as never), {replayed: 2, put: 1, refused: ['title']})
      await tick()
      assert.ok(completePut, 'the replacement was submitted to IndexedDB')
      assert.deepEqual(idb.get(oldKey), older, 'the refused edit still has its old entry while the replacement is pending')
    } finally {
      completePut?.()
    }

    await tick() // let IndexedDB report the deletion after the replacement completed
    await page.drain()
    assert.equal(idb.has(oldKey), false, 'the old entry was dropped after the replacement succeeded')
    assert.deepEqual(idb.get(keptKey), {...newer, fields: older.fields, base: older.base})
    assert.equal(server.doc.title, 'Original title')
    assert.equal(server.doc.subtitle, 'My kept subtitle')
  } finally {
    DL.hideDoc(ID, holder)
    server.gone.add(`?page=${page.name}`)
  }
})

// barkpark#26645: Restore of a deleted doc that is still scheduled. The restored draft is locked
// until Pause to edit, so the edits the delete lost are not written into it: they stay kept in
// this browser, at the restored revision, and the pane puts them back once it is editable.
test('restoring a deleted doc that is scheduled writes no kept edits into the draft; they come back after Pause to edit', async () => {
  server = new Server({title: 'Before the delete', subtitle: 'Sub'})
  const page = await open('restoreScheduled')
  const scope = 'restore-scheduled'
  page.E.setKeepScope(scope)
  const DL: typeof import('./doc-lock.ts') = await import(`./doc-lock.ts?page=${page.name}`)
  const {pendingKey} = await import('./pending-edits.ts')
  const docKey = `${scope}|${ID}`
  // A page that is gone kept these as the doc was deleted.
  const deadKey = pendingKey(docKey, 'gone')
  idb.set(deadKey, {at: 1, type: 'post', rev: server.doc._rev, fields: [['title', 'My kept title']], base: [['title', 'Before the delete']], tab: 'gone'} satisfies Pending)
  const kept = () => [...idb].filter(([k]) => k.startsWith(`${docKey}|`)).map(([, v]) => v as Pending)
  // The pane shows the scheduled draft: locked.
  const holder = {}
  DL.showDoc(ID, holder, true)
  try {
    const unsaved = await page.E.unsavedFor(ID)
    assert.deepEqual(unsaved?.fields, [['title', 'My kept title']])
    // Restore most recent revision (PaneBanners.tsx DeletedBanner): the revision comes back as the draft.
    const restored = server.stamp({...server.doc, title: 'Before the delete'}) as never as import('./data.ts').Doc
    const writes = server.n
    page.E.applyServer(page.qc, restored)
    await page.E.reapply(page.qc, restored, unsaved!.fields, {held: true})
    await tick(250)
    page.E.flush(page.qc, ID)
    await tick(50)
    assert.equal(server.n, writes, 'nothing was written into the locked draft')
    assert.equal(server.doc.title, 'Before the delete')
    assert.equal(page.held().title, 'Before the delete', 'the locked form shows the draft as it is')
    assert.equal(page.E.saveStateOf(ID), 'saved')
    assert.deepEqual(kept().flatMap((p) => p.fields), [['title', 'My kept title']], 'still kept in this browser, once')
    assert.deepEqual(kept().map((p) => p.rev), [restored._rev], 'at the restored revision')

    // Pause to edit: the pane is editable, and puts the kept edits back (DocumentPane recoverPending).
    DL.showDoc(ID, holder, false)
    const r = await page.E.recoverPending(page.qc, page.held() as never)
    assert.ok(r && 'replayed' in r && r.put === 1, `put back quietly: ${J(r)}`)
    await page.drain()
    await tick(250)
    assert.equal(server.doc.title, 'My kept title')
    assert.equal(server.doc.subtitle, 'Sub')
    assert.deepEqual(kept(), [], 'nothing left kept once it is saved')
  } finally {
    DL.hideDoc(ID, holder)
    server.gone.add(`?page=${page.name}`)
  }
})

// barkpark#26645: Restore holds the kept edits in one new entry, then drops the ones they came
// from. When IndexedDB refuses that new entry, the old ones stay: the edits are never lost.
test('restoring a scheduled deleted doc keeps the old kept entries when IndexedDB refuses the new one', async () => {
  server = new Server({title: 'Before the delete', subtitle: 'Sub'})
  const page = await open('restoreHeldFull')
  const scope = 'restore-held-full'
  page.E.setKeepScope(scope)
  const {pendingKey} = await import('./pending-edits.ts')
  const docKey = `${scope}|${ID}`
  const deadKey = pendingKey(docKey, 'gone')
  const dead = {at: 1, type: 'post', rev: server.doc._rev, fields: [['title', 'My kept title']], base: [['title', 'Before the delete']], tab: 'gone'} satisfies Pending
  idb.set(deadKey, dead)
  const kept = () => [...idb].filter(([k]) => k.startsWith(`${docKey}|`))
  try {
    const unsaved = await page.E.unsavedFor(ID)
    assert.deepEqual(unsaved?.fields, [['title', 'My kept title']])
    const restored = server.stamp({...server.doc, title: 'Before the delete'}) as never as import('./data.ts').Doc
    const writes = server.n
    page.E.applyServer(page.qc, restored)
    putFails = true
    await page.E.reapply(page.qc, restored, unsaved!.fields, {held: true})
    putFails = false
    await tick(50)
    assert.equal(server.n, writes, 'nothing was written into the locked draft')
    assert.deepEqual(kept(), [[deadKey, dead]], 'the entry they came from is still kept, as it was')
    assert.deepEqual((await page.E.unsavedFor(ID))?.fields, [['title', 'My kept title']], 'and still offered')
  } finally {
    putFails = false
    idb.delete(deadKey)
    server.gone.add(`?page=${page.name}`)
  }
})

// barkpark#26645: even if put's request fires onsuccess, a late transaction abort means nothing
// committed; original kept entries must still stay intact.
test('restoring a scheduled deleted doc keeps the old kept entries when the IndexedDB transaction aborts after onsuccess', async () => {
  server = new Server({title: 'Before the delete', subtitle: 'Sub'})
  const page = await open('restoreHeldAbort')
  const scope = 'restore-held-abort'
  page.E.setKeepScope(scope)
  const {pendingKey} = await import('./pending-edits.ts')
  const docKey = `${scope}|${ID}`
  const deadKey = pendingKey(docKey, 'gone')
  const dead = {at: 1, type: 'post', rev: server.doc._rev, fields: [['title', 'My kept title']], base: [['title', 'Before the delete']], tab: 'gone'} satisfies Pending
  idb.set(deadKey, dead)
  const kept = () => [...idb].filter(([k]) => k.startsWith(`${docKey}|`))
  try {
    const unsaved = await page.E.unsavedFor(ID)
    assert.deepEqual(unsaved?.fields, [['title', 'My kept title']])
    const restored = server.stamp({...server.doc, title: 'Before the delete'}) as never as import('./data.ts').Doc
    const writes = server.n
    page.E.applyServer(page.qc, restored)
    putAborts = true
    await page.E.reapply(page.qc, restored, unsaved!.fields, {held: true})
    putAborts = false
    await tick(50)
    assert.equal(server.n, writes, 'nothing was written into the locked draft')
    assert.deepEqual(kept(), [[deadKey, dead]], 'the entry they came from is still kept after transaction abort')
    assert.deepEqual((await page.E.unsavedFor(ID))?.fields, [['title', 'My kept title']], 'and still offered')
  } finally {
    putAborts = false
    idb.delete(deadKey)
    server.gone.add(`?page=${page.name}`)
  }
})

const settleTitle = () => new Promise<void>((done) => setImmediate(done))

// locked-kept-revision: the browser is online. Fail the mutation, then let
// requests through again before the original field blurs on tab close.
async function failedTitle(t: TestContext, name: string) {
  server = new Server({_type: 'fieldTypes', title: 'Kept draft'})
  const page = await open(name)
  page.E.setKeepScope(name)
  t.after(() => { server.gone.add(`?page=${name}`) })
  assert.equal(navigator.onLine, true)
  t.mock.timers.enable({apis: ['setTimeout', 'Date'], now: Date.now()})
  const post = t.mock.method(server, 'fetch', async () => { throw new TypeError('Failed to fetch') })
  page.E.edit(page.qc, page.held() as never, 'title', 'Kept draft kept')
  await settleTitle()
  t.mock.timers.tick(210) // KEEP_GAP_MS
  await settleTitle()
  assert.equal(post.mock.callCount(), 1)
  assert.equal(page.E.saveStateOf(ID), 'error')
  const key = page.E.keepKeyOf(ID)!
  assert.deepEqual((idb.get(key) as Pending).fields, [['title', 'Kept draft kept']])
  post.mock.restore()
  return {...page, key}
}

test('a kept title waits across the closing tab’s blur and a revision URL until the draft opens', async (t) => {
  const source = await failedTitle(t, 'titleSource')
  source.E.flush(source.qc, ID)
  await settleTitle()
  assert.equal(server.doc.title, 'Kept draft', 'blur must not bypass the pending network retry')
  server.gone.add(`?page=${source.name}`)
  t.mock.timers.reset() // Closing the source tab cancels its retry.

  const tab = await open('titleRevision')
  const DL: typeof import('./doc-lock.ts') = await import(`./doc-lock.ts?page=${tab.name}`)
  const {parsePanes} = await import('./panes.ts')
  const {formLocked} = await import('./form-lock.ts')
  const pane = parsePanes(`fieldTypes;${ID},rev=published`).at(-1)!
  t.after(() => {
    DL.hideDoc(ID, pane)
    server.gone.add(`?page=${tab.name}`)
  })
  tab.E.setKeepScope(source.name)
  DL.showDoc(ID, pane, formLocked({revision: pane.kind === 'doc' && !!pane.rev, published: false, scheduled: false, gone: false, canWrite: true}))
  assert.equal(await tab.E.recoverPending(tab.qc, tab.held() as never), null)
  await tab.drain()
  assert.equal(server.doc.title, 'Kept draft')
  assert.equal(idb.has(source.key), true)
  DL.showDoc(ID, pane, false)
  await tab.E.recoverPending(tab.qc, tab.held() as never)
  await tab.drain()
  assert.equal(server.doc.title, 'Kept draft kept')
  assert.equal(server.whole.get('title'), 1)
})

test('a failed title save cannot retry on a revision in the same tab and resumes on the draft', async (t) => {
  const page = await failedTitle(t, 'titleRetry')
  const DL: typeof import('./doc-lock.ts') = await import(`./doc-lock.ts?page=${page.name}`)
  const pane = {}
  DL.showDoc(ID, pane, true)
  t.after(() => DL.hideDoc(ID, pane))
  t.mock.timers.tick(2000) // let the online retry fire while the revision is open
  await settleTitle()
  assert.equal(server.doc.title, 'Kept draft')
  assert.equal(idb.has(page.key), true)
  const beacon = t.mock.fn(() => true)
  Object.defineProperty(navigator, 'sendBeacon', {value: beacon, configurable: true})
  t.after(() => { Reflect.deleteProperty(navigator, 'sendBeacon') })
  page.E.flushOnUnload()
  assert.equal(beacon.mock.callCount(), 0)
  DL.showDoc(ID, pane, false)
  t.mock.timers.tick(2000)
  await settleTitle()
  assert.equal(server.doc.title, 'Kept draft kept')
  assert.equal(server.whole.get('title'), 1)
})
