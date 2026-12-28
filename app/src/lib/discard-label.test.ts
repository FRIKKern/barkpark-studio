// "Not saved" in the document's footer after Discard changes: gone once Barkpark has discarded the
// draft, there while it has not (refused, or no answer), and there for words typed meanwhile, which
// go to Barkpark as they always did. lib/edits.ts itself, against a Barkpark kept in memory
// (save-flow.hooks.mjs), one document per case.
import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {test} from 'node:test'
import {QueryClient} from '@tanstack/react-query'

register('./save-flow.hooks.mjs', import.meta.url)
// The footer's own hook (useSaveState) without a page: what its store reads now, and how it is told.
const react = 'export const useSyncExternalStore = (subscribe, read) => ((globalThis.footerStore = {subscribe}), read())'
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === 'react' && context.parentURL?.endsWith('/src/lib/edits.ts') ? {url: `data:text/javascript,${encodeURIComponent(react)}`, shortCircuit: true} : next(specifier, context),
})
Object.defineProperty(globalThis.navigator, 'onLine', {value: true, configurable: true})

type Row = Record<string, unknown> & {_rev: string; _draft: boolean}
type Mutation = {discardDraft?: {id: string}; patch?: {id: string; ifRevisionID?: string; set?: Record<string, unknown>}}
type Refusal = {status: number; body: unknown}
/** What happens to the next request for a document: a refusal, a throw (no answer), or nothing (it lands). */
type Fault = () => Refusal | undefined | Promise<Refusal | undefined>
const refusal = (status: number, code: string): Refusal => ({status, body: {error: {code, message: 'No'}}})
const refused = (status: number, code: string): Fault => () => refusal(status, code)
const lost: Fault = () => {
  throw new TypeError('fetch failed')
}
/** A request held until `release`, which may refuse it. */
function hold() {
  let release: (answer?: Refusal) => void = () => {}
  const answered = new Promise<Refusal | undefined>((go) => (release = go))
  return {fault: () => answered, release}
}

let n = 0
const row = (id: string, fields: Record<string, unknown>, draft: boolean): Row => {
  n++
  return {_type: 'post', _hasPublished: true, ...fields, _id: draft ? `drafts.${id}` : id, _publishedId: id, _draft: draft, _rev: `r${n}`, _updatedAt: new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString()}
}
const barkpark = new Map<string, {now: Row; published: Row; sent: Mutation[]; faults: Fault[]}>()
;(globalThis as Record<string, unknown>).saveFlowServer = {
  read: async (_page: string, _type: string, id: string) => barkpark.get(id)!.now,
  fetch: async (_page: string, _url: string, init: {body: string}) => {
    const {mutations} = JSON.parse(init.body) as {mutations: Mutation[]}
    const id = mutations[0]!.discardDraft?.id ?? mutations[0]!.patch!.id
    const at = barkpark.get(id)!
    at.sent.push(...mutations)
    const no = await at.faults.shift()?.()
    if (no) return {ok: false, status: no.status, json: async () => no.body}
    for (const m of mutations) at.now = m.discardDraft ? at.published : row(id, {...at.now, ...m.patch!.set}, true)
    return {ok: true, status: 200, json: async () => ({results: [{id, document: at.now}]})}
  },
}
const E = await import('./edits.ts')

/** A published document with a draft, open in this page. */
function open(id: string) {
  const published = row(id, {title: 'Published', subtitle: 'Original'}, false)
  const draft = row(id, {title: 'Draft', subtitle: 'Original'}, true)
  const at = {now: draft, published, sent: [] as Mutation[], faults: [] as Fault[]}
  barkpark.set(id, at)
  const qc = new QueryClient()
  qc.setQueryData(['doc', id], draft)
  qc.setQueryData(['doc-published', id], published)
  const held = () => qc.getQueryData<Row>(['doc', id])!
  return {
    ...at,
    draft,
    held,
    type: (field: string, value: string) => (E.edit(qc, held() as never, field, value), E.flush(qc, id)),
    discard: () => E.discardDraft(qc, held() as never),
    label: () => E.useSaveState(id).state,
  }
}
async function until(what: string, holds: () => boolean) {
  for (let i = 0; i < 400 && !holds(); i++) await new Promise((go) => setTimeout(go, 5))
  assert.ok(holds(), what)
}

for (const [state, fault] of [['refused', refused(403, 'forbidden')], ['error', refused(500, 'internal_error')]] as const)
  test(`a discard that went through takes "Not saved" (${state}) off the footer`, async () => {
    const page = open(`went-${state}`)
    page.faults.push(fault)
    page.type('title', 'Not taken')
    await until('the save was refused', () => page.label() === state)
    let told = 0
    const stop = ((globalThis as Record<string, unknown>).footerStore as {subscribe: (l: () => void) => () => void}).subscribe(() => told++)
    await page.discard()
    stop()
    assert.equal(page.held().title, 'Published')
    assert.equal(page.label(), 'saved')
    assert.ok(told > 0, 'the footer was told to read it again')
    assert.deepEqual(page.sent.map((m) => Object.keys(m)[0]), ['patch', 'discardDraft'], 'nothing more was sent')
  })

for (const [how, fault] of [['was refused', refused(500, 'internal_error')], ['got no answer', lost]] as const)
  test(`a discard that ${how} leaves "Not saved" on the footer`, async () => {
    const page = open(`failed ${how}`)
    page.faults.push(refused(403, 'forbidden'), fault)
    page.type('title', 'Not taken')
    await until('the save was refused', () => page.label() === 'refused')
    await assert.rejects(page.discard())
    assert.equal(page.label(), 'refused')
  })

test('after a discard, new words that are refused are "Not saved" again, also when their own discard fails', async () => {
  const page = open('again')
  page.faults.push(refused(403, 'forbidden'))
  page.type('title', 'First')
  await until('the first save was refused', () => page.label() === 'refused')
  await page.discard()
  assert.equal(page.label(), 'saved')
  page.faults.push(refused(403, 'forbidden'), refused(500, 'internal_error'))
  page.type('title', 'Second')
  await until('the second save was refused', () => page.label() === 'refused')
  await assert.rejects(page.discard())
  assert.equal(page.label(), 'refused')
})

test('words typed while the discard is on its way keep their label, and go once, on the revision they were typed on', async () => {
  const page = open('meanwhile')
  const discard = hold()
  const save = hold()
  page.faults.push(refused(403, 'forbidden'), discard.fault, save.fault)
  page.type('title', 'Not taken')
  await until('the save was refused', () => page.label() === 'refused')
  const done = page.discard()
  await until('the discard is on its way', () => page.sent.some((m) => m.discardDraft))
  page.type('subtitle', 'Typed meanwhile')
  await until('the new words are on their way', () => page.sent.length === 3)
  discard.release()
  await done
  assert.equal(page.label(), 'saving', 'the new words are not saved yet')
  save.release(refusal(403, 'forbidden'))
  await until('the new words were refused', () => page.label() === 'refused')
  const {set, ifRevisionID} = page.sent[2]!.patch!
  assert.deepEqual({set, ifRevisionID}, {set: {subtitle: 'Typed meanwhile'}, ifRevisionID: page.draft._rev})
  assert.equal(page.sent.length, 3)
})
