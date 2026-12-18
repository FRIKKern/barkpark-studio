import {describe, test, after} from 'node:test'
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {QueryClient} from '@tanstack/react-query'
// task-8eefa46ccbe23d49: one rule for what the save queue sends again. Only what can go better
// later goes again (a 5xx, 408, 429, a conflict the queue replays); any other refusal (4xx) is
// final: one call, state refused in Barkpark's words (or one naming the status), every value
// kept (here and in this browser's store), and a createDoc rejects so its caller's toast runs.
// lib/edits.ts against a Barkpark kept in memory (save-flow.hooks.mjs), one document per case.
register('./save-flow.hooks.mjs', import.meta.url)
Object.defineProperty(globalThis.navigator, 'onLine', {value: true, configurable: true})

/** IndexedDB as lib/pending-edits.ts uses it (as save-flow.test.ts has it): what this browser keeps. */
const idb = new Map<string, unknown>()
const later = <T,>(result: () => T) => {
  const req: {result?: T; onsuccess?: () => void} = {}
  queueMicrotask(() => ((req.result = result()), req.onsuccess?.()))
  return req
}
const inRange = (k: string, r?: {lower: string; upper: string}) => !r || (k >= r.lower && k <= r.upper)
const store = {
  put: (v: unknown, k: string) => later(() => void idb.set(k, structuredClone(v))),
  delete: (k: string) => later(() => void idb.delete(k)),
  get: (k: string) => later(() => structuredClone(idb.get(k))),
  getAll: (r?: {lower: string; upper: string}) => later(() => [...idb].filter(([k]) => inRange(k, r)).map(([, v]) => structuredClone(v))),
  getAllKeys: (r?: {lower: string; upper: string}) => later(() => [...idb.keys()].filter((k) => inRange(k, r))),
}
Object.assign(globalThis, {
  indexedDB: {
    open: () =>
      later(() => ({
        transaction: () => {
          const tx: {objectStore: () => typeof store; oncomplete?: () => void} = {objectStore: () => store}
          queueMicrotask(() => queueMicrotask(() => tx.oncomplete?.()))
          return tx
        },
      })),
  },
  IDBKeyRange: {bound: (lower: string, upper: string) => ({lower, upper})},
})

type Answer = {status: number; body?: unknown}
/** Each document's answers, in order; once they run out, its writes land. */
const answers = new Map<string, Answer[]>()
const calls = new Map<string, number>()
const readFails = new Set<string>()
const stored = new Map<string, Record<string, unknown>>()
const now = (id: string, fields: Record<string, unknown>, rev: string) => ({_id: `drafts.${id}`, _publishedId: id, _type: 'side', _rev: rev, _updatedAt: new Date().toISOString(), _draft: true, _hasPublished: false, ...fields})
;(globalThis as Record<string, unknown>).saveFlowServer = {
  read: async (_page: string, _type: string, id: string) => {
    if (readFails.delete(id)) throw new TypeError('fetch failed') // once
    return stored.get(id) ?? null
  },
  fetch: async (_page: string, _url: string, init: {body: string}) => {
    const m = (JSON.parse(init.body).mutations as {create?: Record<string, unknown> & {_id: string}; patch?: {id: string; set?: Record<string, unknown>}}[]).at(-1)!
    const id = m.create?._id ?? m.patch!.id
    calls.set(id, (calls.get(id) ?? 0) + 1)
    const a = answers.get(id)?.shift()
    if (a) return {ok: false, status: a.status, json: async () => a.body ?? {}}
    const doc = now(id, {...(stored.get(id) ?? {}), ...(m.create ?? {}), ...(m.patch?.set ?? {})}, `r${calls.get(id)}`)
    stored.set(id, doc)
    return {ok: true, status: 200, json: async () => ({transactionId: doc._rev, results: [{id, operation: m.create ? 'create' : 'update', document: doc}]})}
  },
}
const E = await import('./edits.ts')
E.setKeepScope('s')
after(() => E.forgetEdits())

const refusal = (code: string, message: string) => ({error: {code, message}})
const settle = (p: Promise<void>) => p.then(() => 'created', (err: Error) => `rejected: ${err.message}`)
const wait = (ms: number) => new Promise((go) => setTimeout(go, ms))
/** A time limit that keeps no test process waiting for it. */
const cap = (ms: number) => new Promise((go) => setTimeout(go, ms).unref()).then(() => 'pending')

// The three at once (each waits out the 2 s retry timer): different documents, one budget.
describe('the save queue gives up only on what cannot go better', {concurrency: true}, () => {
test('a create refused 403, 400, 422 without findings or 409 (not there when read): one call, refused, values kept, createDoc rejects', async () => {
  const qc = new QueryClient()
  const cases: [string, Answer, string][] = [
    ['c403', {status: 403, body: refusal('forbidden', 'Not allowed to write side')}, 'Not allowed to write side.'],
    ['c400', {status: 400, body: refusal('bad_request', 'Unknown mutation')}, 'Unknown mutation.'],
    ['c422', {status: 422, body: refusal('invalid_document', 'The document is not valid')}, 'The document is not valid.'],
    ['c409', {status: 409, body: refusal('conflict', 'That id is taken')}, 'That id is taken.'],
    ['c409fixed', {status: 409, body: {error: {code: 'fixed_document', message: 'no', details: {action: 'create', type: 'side'}}}}, 'side has a fixed set of documents. A new one cannot be created.'],
    ['c400bare', {status: 400}, 'Barkpark refused the change (400)'],
  ]
  for (const [id, a] of cases) answers.set(id, [a])
  const made = cases.map(([id]) => settle(E.createDoc(qc, 'side', id, {asIs: {tittel: `Ny ${id}`}})))
  const said = await Promise.race([Promise.all(made), cap(3000)])
  assert.deepEqual(said, cases.map(([, , why]) => `rejected: ${why}`))
  // No retry: a plain failure's 2 s timer would have sent each again by now.
  await wait(2100)
  for (const [id] of cases) {
    assert.equal(calls.get(id), 1, id)
    assert.equal(E.saveStateOf(id), 'refused', id)
    assert.equal(qc.getQueryData<{tittel?: string}>(['doc', id])?.tittel, `Ny ${id}`, id)
  }
})

test('an edit refused 400 without findings: one call, refused, the value kept on screen and in this browser', async () => {
  const qc = new QueryClient()
  const id = 'p400'
  stored.set(id, now(id, {tittel: 'Om oss'}, 'r0'))
  qc.setQueryData(['doc', id], stored.get(id))
  answers.set(id, [{status: 400, body: refusal('bad_request', 'Unknown field')}])
  E.edit(qc, stored.get(id) as never, 'tittel', 'Om oss nå')
  E.flush(qc, id)
  await wait(2400)
  assert.equal(calls.get(id), 1)
  assert.equal(E.saveStateOf(id), 'refused')
  assert.equal(qc.getQueryData<{tittel?: string}>(['doc', id])?.tittel, 'Om oss nå')
  const kept = [...idb].filter(([k]) => k.includes(`|${id}|`)).map(([, v]) => v) as {fields: [string, unknown][]}[]
  assert.deepEqual(kept.flatMap((k) => k.fields), [['tittel', 'Om oss nå']])
})

test('what can go better later still goes again: a 500, 408, 429, a 409 the read cannot explain, a stale rev', async () => {
  const qc = new QueryClient()
  const cases: [string, Answer][] = [
    ['r500', {status: 500, body: refusal('internal_error', 'Internal Server Error')}],
    ['r408', {status: 408}],
    ['r429', {status: 429, body: refusal('rate_limited', 'Slow down')}],
    ['r409', {status: 409, body: refusal('conflict', 'already been taken')}],
  ]
  readFails.add('r409')
  for (const [id, a] of cases) answers.set(id, [a])
  const made = cases.map(([id]) => settle(E.createDoc(qc, 'side', id, {asIs: {tittel: id}})))
  // An edit on a stale rev: read theirs, send again on it. When that read fails, it is a plain
  // failure and goes again on the 2 s timer. (Past five rebases it stops: the test below.)
  const stale = refusal('precondition_failed', 'document revision mismatch')
  const edits: [string, Answer[], number][] = [
    ['p412', [{status: 412, body: stale}], 2],
    ['p412x5', Array(5).fill({status: 412, body: stale}), 6],
    ['p412read', [{status: 412, body: stale}], 2],
  ]
  readFails.add('p412read')
  for (const [id, a] of edits) {
    stored.set(id, now(id, {tittel: 'Om oss'}, 'r0'))
    qc.setQueryData(['doc', id], stored.get(id))
    answers.set(id, [...a])
    E.edit(qc, stored.get(id) as never, 'tittel', 'Om oss nå')
    E.flush(qc, id)
  }
  assert.deepEqual(await Promise.race([Promise.all(made), cap(4500)]), cases.map(() => 'created'))
  for (const [id] of cases) assert.equal(calls.get(id), 2, id)
  const saved = await Promise.race([Promise.all(edits.map(([id]) => E.whenSaved(id))).then(() => 'saved'), cap(4500)])
  assert.equal(saved, 'saved', edits.map(([id]) => `${id} ${E.saveStateOf(id)}`).join(', '))
  for (const [id, , n] of edits) {
    assert.equal(calls.get(id), n, id)
    assert.equal((stored.get(id) as {tittel?: string}).tittel, 'Om oss nå', id)
  }
})
// Barkpark decision 0022: a fields-fenced patch whose own field another editor changed is a 422
// field_conflict, no longer a 412. The queue reads theirs, rebases and sends again, as for a 412,
// and stops past five rebases. Any other 422 (validation_failed, another code, none) stays final.
test('a 422 field_conflict is rebased and sent again as a 412 is; any other 422 is final', async () => {
  const qc = new QueryClient()
  const fieldConflict = {status: 422, body: {error: {code: 'field_conflict', message: 'A fenced field changed since ifRevisionID', details: {fields: ['tittel'], expected: 'r0', actual: 'r1', id: 'x', index: 0}}}}
  const rebased: [string, Answer[], number][] = [
    ['f422', [fieldConflict], 2],
    ['f422x5', Array(5).fill(fieldConflict), 6],
  ]
  const final: [string, Answer][] = [
    ['v422', {status: 422, body: refusal('validation_failed', 'The document is not valid')}],
    ['v422findings', {status: 422, body: {error: {code: 'validation_failed', message: 'invalid', findings: [{path: '/tittel', code: 'required', params: {}, message: 'Required'}]}}}],
    ['o422', {status: 422, body: refusal('invalid_document', 'field_conflict is not this')}],
    ['n422', {status: 422, body: {error: {message: 'no code'}}}],
    ['b422', {status: 422}],
  ]
  for (const [id, a] of [...rebased.map(([id, a]) => [id, a] as const), ...final.map(([id, a]) => [id, [a]] as const)]) {
    stored.set(id, now(id, {tittel: 'Om oss'}, 'r0'))
    qc.setQueryData(['doc', id], stored.get(id))
    answers.set(id, [...a])
    E.edit(qc, stored.get(id) as never, 'tittel', 'Om oss nå')
    E.flush(qc, id)
  }
  const saved = await Promise.race([Promise.all(rebased.map(([id]) => E.whenSaved(id))).then(() => 'saved'), cap(4500)])
  assert.equal(saved, 'saved', rebased.map(([id]) => `${id} ${E.saveStateOf(id)}`).join(', '))
  for (const [id, , n] of rebased) {
    assert.equal(calls.get(id), n, id)
    assert.equal((stored.get(id) as {tittel?: string}).tittel, 'Om oss nå', id)
  }
  // No rebase and no 2 s retry for the rest: one call each, refused, the value kept.
  await wait(2400)
  for (const [id] of final) {
    assert.equal(calls.get(id), 1, id)
    assert.equal(E.saveStateOf(id), 'refused', id)
    assert.equal(qc.getQueryData<{tittel?: string}>(['doc', id])?.tittel, 'Om oss nå', id)
    assert.equal((stored.get(id) as {tittel?: string}).tittel, 'Om oss', id)
  }
})

test('past five rebases a 422 field_conflict stops as a 412 does: no timer, values kept, Retry offered', async () => {
  const qc = new QueryClient()
  const id = 'cap-f422'
  const fieldConflict = {status: 422, body: {error: {code: 'field_conflict', message: 'A fenced field changed', details: {fields: ['tittel']}}}}
  stored.set(id, now(id, {tittel: 'Om oss'}, 'r0'))
  qc.setQueryData(['doc', id], stored.get(id))
  answers.set(id, Array(6).fill(fieldConflict))
  E.edit(qc, stored.get(id) as never, 'tittel', 'Om oss nå')
  E.flush(qc, id)
  await wait(4500)
  assert.equal(calls.get(id), 6)
  assert.equal(E.saveStateOf(id), 'refused')
  assert.equal(qc.getQueryData<{tittel?: string}>(['doc', id])?.tittel, 'Om oss nå')
  E.retrySave(qc, id)
  assert.equal(await Promise.race([E.whenSaved(id).then(() => 'saved'), cap(4500)]), 'saved')
  assert.equal(calls.get(id), 7)
  assert.equal((stored.get(id) as {tittel?: string}).tittel, 'Om oss nå')
})

// task-b75cf995142c2105: a conflict five rebases did not cure stops; it was sent again every 2 s
// for as long as the tab was open. Every value is kept, the person is told (Retry offered), and
// Retry, typing on or a newer read of theirs starts it again, with five rebases anew.
test('past five rebases a 409/412 stops: no more sends, values kept, Retry offered; Retry, typing on or a newer read start it again', async () => {
  const qc = new QueryClient()
  const stale = refusal('precondition_failed', 'document revision mismatch')
  const ids = ['cap-retry', 'cap-typing', 'cap-read', 'cap-412', 'cap-again']
  for (const id of ids) {
    stored.set(id, now(id, {tittel: 'Om oss'}, 'r0'))
    qc.setQueryData(['doc', id], stored.get(id))
    answers.set(id, Array(id === 'cap-again' ? 12 : 6).fill(id === 'cap-412' ? {status: 412, body: stale} : {status: 409, body: refusal('conflict', 'revision conflict')}))
    E.edit(qc, stored.get(id) as never, 'tittel', 'Om oss nå')
    E.flush(qc, id)
  }
  // The first send and five rebased ones, then nothing, however long the tab stays open: no timer
  // (on main the 2 s retry had sent five more in this time). Only an event starts it again.
  await wait(10_500)
  for (const id of ids) {
    assert.equal(calls.get(id), 6, id)
    assert.equal(E.saveStateOf(id), 'refused', id)
    assert.equal(qc.getQueryData<{tittel?: string}>(['doc', id])?.tittel, 'Om oss nå', id)
    assert.equal((stored.get(id) as {tittel?: string}).tittel, 'Om oss', id)
    const kept = [...idb].filter(([k]) => k.includes(`|${id}|`)).map(([, v]) => v) as {fields: [string, unknown][]}[]
    assert.deepEqual(kept.flatMap((k) => k.fields), [['tittel', 'Om oss nå']], `${id} kept in this browser`)
  }
  // The answers are spent: the next send lands.
  E.retrySave(qc, 'cap-retry')
  E.edit(qc, qc.getQueryData(['doc', 'cap-typing']) as never, 'tittel', 'Om oss nå!')
  E.flush(qc, 'cap-typing')
  // A newer revision of theirs starts it again (sent at the page's own pace: flushed here); the
  // revision it stopped on does not.
  E.applyServer(qc, now('cap-read', {tittel: 'Om oss'}, 'r9') as never)
  assert.equal(E.saveStateOf('cap-read'), 'saving')
  E.flush(qc, 'cap-read')
  E.applyServer(qc, now('cap-412', {tittel: 'Om oss'}, 'r0') as never)
  assert.equal(E.saveStateOf('cap-412'), 'refused')
  // One newer revision buys five rebases, not a timer: still in conflict, it stops again.
  E.applyServer(qc, now('cap-again', {tittel: 'Om oss'}, 'r9') as never)
  E.flush(qc, 'cap-again')
  const saved = await Promise.race([Promise.all(['cap-retry', 'cap-typing', 'cap-read'].map((id) => E.whenSaved(id))).then(() => 'saved'), cap(4500)])
  assert.equal(saved, 'saved', ids.map((id) => `${id} ${E.saveStateOf(id)}`).join(', '))
  assert.deepEqual(['cap-retry', 'cap-typing', 'cap-read'].map((id) => [calls.get(id), (stored.get(id) as {tittel?: string}).tittel]), [[7, 'Om oss nå'], [7, 'Om oss nå!'], [7, 'Om oss nå']])
  await wait(2500)
  assert.deepEqual([calls.get('cap-again'), E.saveStateOf('cap-again')], [12, 'refused'])
  assert.equal((stored.get('cap-again') as {tittel?: string}).tittel, 'Om oss')
  // Left alone, it stays stopped.
  assert.equal(calls.get('cap-412'), 6)
  assert.equal(E.saveStateOf('cap-412'), 'refused')
})

// task-1c4d6cf5812b2e19: a stopped save stays quiet on blur or pane close (a flush), and Retry and
// typing on each start it again with five fresh rebases: still in conflict, it stops again at 12.
test('a stopped save sends nothing on a flush; Retry and typing on each restart it with five fresh rebases', async () => {
  const qc = new QueryClient()
  const ids = ['quiet-blur', 'quiet-retry', 'quiet-typing']
  const conflict = {status: 409, body: refusal('conflict', 'revision conflict')}
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 40 && !ok(); i++) await wait(50)
  }
  for (const id of ids) {
    stored.set(id, now(id, {tittel: 'Om oss'}, 'r0'))
    qc.setQueryData(['doc', id], stored.get(id))
    answers.set(id, Array(12).fill(conflict))
    E.edit(qc, stored.get(id) as never, 'tittel', 'Om oss nå')
    E.flush(qc, id)
  }
  await until(() => ids.every((id) => E.saveStateOf(id) === 'refused'))
  assert.deepEqual(ids.map((id) => calls.get(id)), [6, 6, 6])
  // Three blurs: no write, and the footer never says Saving.
  // (A send says Saving as it starts, in the flush's own call: read right after it.)
  const said: string[] = []
  for (let i = 0; i < 3; i++) (E.flush(qc, 'quiet-blur'), said.push(E.saveStateOf('quiet-blur')), await wait(100))
  assert.equal(calls.get('quiet-blur'), 6)
  assert.deepEqual([...said, E.saveStateOf('quiet-blur')], ['refused', 'refused', 'refused', 'refused'])
  // Retry, and typing on: each gets five rebases anew (1 + 5 more calls), then stops again.
  E.retrySave(qc, 'quiet-retry')
  E.edit(qc, qc.getQueryData(['doc', 'quiet-typing']) as never, 'tittel', 'Om oss nå!')
  E.flush(qc, 'quiet-typing')
  await until(() => calls.get('quiet-retry') === 12 && calls.get('quiet-typing') === 12 && E.saveStateOf('quiet-retry') === 'refused' && E.saveStateOf('quiet-typing') === 'refused')
  assert.deepEqual([calls.get('quiet-retry'), E.saveStateOf('quiet-retry'), calls.get('quiet-typing'), E.saveStateOf('quiet-typing')], [12, 'refused', 12, 'refused'])
  assert.deepEqual(ids.map((id) => (stored.get(id) as {tittel?: string}).tittel), ['Om oss', 'Om oss', 'Om oss'])
})
})

// A thrown refusal is cut at 600 characters, but always whole JSON: past that, its code and a
// message cut to fit (lib/edits.ts refusalText), so a long field_conflict is still read as one,
// and a malformed message never is (lib/findings.ts isFieldConflict).
test('refusalText: a long refusal keeps its code, whole JSON, at most 600 characters', async () => {
  const {isFieldConflict} = await import('./findings.ts')
  const long = {code: 'field_conflict', message: `"quoted" \\ ${'x'.repeat(2000)}`, details: {fields: Array.from({length: 200}, (_, i) => `f${i}`)}}
  const text = E.refusalText(long, {error: long})
  assert.ok(text.length <= 600, `${text.length}`)
  assert.equal(JSON.parse(text).error.code, 'field_conflict')
  assert.equal(isFieldConflict(`mutate 422: ${text}`), true)
  const short = {code: 'validation_failed', message: 'bad'}
  assert.equal(E.refusalText(short, {error: short}), JSON.stringify({error: short}))
  assert.ok(E.refusalText(undefined, {junk: 'y'.repeat(900)}).length <= 600)
})

// A validation refusal past 8,000 characters (lib/edits.ts findingsText) is whole JSON with its
// code and findings, so findingsOf reads it and the save is never sent again as a set.
test('findingsText: findings over 8,000 characters stay whole JSON, read by findingsOf', async () => {
  const {findingsOf} = await import('./findings.ts')
  const many = Array.from({length: 80}, (_, i) => ({path: `/f${i}`, code: 'max_length', params: {max: i}, message: `"quoted" \\ ${'x'.repeat(500)}`}))
  const huge = [{path: `/${'p'.repeat(20_000)}`, code: 'c'.repeat(5000), params: {blob: 'b'.repeat(9000)}, message: '"'.repeat(20_000)}]
  for (const findings of [many, huge]) {
    const text = E.findingsText('validation_failed', 'm'.repeat(5000), findings)
    assert.ok(JSON.stringify({error: {code: 'validation_failed', message: 'm'.repeat(5000), findings}}).length > 8000)
    assert.ok(text.length <= 8000, `${text.length}`)
    const body = JSON.parse(text)
    assert.equal(body.error.code, 'validation_failed')
    assert.ok(body.error.message.length <= 400)
    const read = findingsOf(`mutate 422: ${text}`)
    assert.ok(read?.length, 'findings read')
    assert.equal(read[0]!.path.slice(0, 2), findings[0]!.path.slice(0, 2))
  }
  const small = [{path: '/a', code: 'required', message: 'Required'}]
  assert.equal(E.findingsText('validation_failed', 'bad', small), JSON.stringify({error: {code: 'validation_failed', message: 'bad', findings: small}}))
})
