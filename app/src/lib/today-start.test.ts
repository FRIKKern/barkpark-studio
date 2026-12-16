import {test, after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {register} from 'node:module'
import {QueryClient, onlineManager} from '@tanstack/react-query'
// G2 (task-a34b8c24295dd488): "$today" is resolved in one place, lib/today-start.ts, under
// edits.ts's draftNew and createDoc. These run edits.ts as the browser does, its server side
// stubbed (save-flow.hooks.mjs), against a Barkpark in memory that keeps each create it gets.
register('./save-flow.hooks.mjs', import.meta.url)
Object.defineProperty(globalThis.navigator, 'onLine', {value: true, configurable: true})
const g = globalThis as Record<string, unknown>
const creates: Record<string, unknown>[] = []
g.saveFlowServer = {
  read: async () => null,
  fetch: async (_page: string, _url: string, init: {body: string}) => {
    const c = (JSON.parse(init.body).mutations as {create?: Record<string, unknown> & {_id: string}}[])[0]!.create!
    creates.push(c)
    const document = {...c, _id: `drafts.${c._id}`, _publishedId: c._id, _rev: 'r1', _updatedAt: new Date().toISOString(), _draft: true, _hasPublished: false}
    return {ok: true, status: 200, json: async () => ({transactionId: 'r1', results: [{id: c._id, operation: 'create', document}]})}
  },
}
const E = await import('./edits.ts')
const {zoneWait, zoneFresh, startValues} = await import('./today-start.ts')
const {dateIn} = await import('./today.ts')
const {addItemStart} = await import('./incoming-refs.ts')
after(() => E.forgetEdits())

const tick = (ms = 0) => new Promise((go) => setTimeout(go, ms))
let n = 0
const newId = () => `today-${++n}`
/** A page whose root loader has read the workspace's locale (`undefined`: not read yet). */
function page(locale?: object) {
  const qc = new QueryClient()
  if (locale) qc.setQueryData(['locale'], locale)
  return qc
}
// A zone on another date than UTC's at this hour (Kiritimati UTC+14 from 10:00 UTC, Pago Pago
// UTC-11 before), so a test that got UTC instead of the workspace's zone goes red.
const ZONE = new Date().getUTCHours() >= 10 ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago'
const ZONED = {locale: 'nb-NO', timeZone: ZONE}
const held = (qc: QueryClient, id: string) => qc.getQueryData<Record<string, unknown>>(['doc', id])
/** Today in `zone`, read on both sides of the call (a run across midnight takes either). */
async function today(zone: string, run: () => Promise<unknown>) {
  const before = dateIn(new Date(), zone)
  const out = await run()
  return {out, days: [before, dateIn(new Date(), zone)]}
}
/** A draft's create, as its first edit sends it: the pending create with the edit on top. */
async function firstCreate(qc: QueryClient, id: string) {
  for (let i = 0; i < 100 && !held(qc, id); i++) await tick(5)
  assert.ok(held(qc, id), 'the draft opened')
  E.edit(qc, held(qc, id) as never, 'notat', 'x')
  E.flush(qc, id)
  await E.whenSaved(id)
  return creates.find((c) => c._id === id)!
}

test('draftNew: a new sak from initialValues $today holds today in the workspace zone, in the draft and in its create', async () => {
  const qc = page(ZONED)
  const id = newId()
  const {out, days} = await today(ZONE, async () => {
    E.draftNew(qc, 'sak', id, {schema: {publisert: '$today', tittel: 'Ny sak'}})
    return held(qc, id)
  })
  assert.ok(days.includes((out as {publisert: string}).publisert), 'the draft shows today')
  assert.ok(!days.includes(dateIn(new Date(), 'Etc/UTC')), `${ZONE} is not on UTC's date now`)
  const sent = await firstCreate(qc, id)
  assert.ok(days.includes(sent.publisert as string), `the create holds today, not ${sent.publisert}`)
  assert.equal(sent.tittel, 'Ny sak')
})

test("a reload before the first edit (template=…): a config template's $today is resolved too", async () => {
  // DocumentPane reopens the template with its local values and the type defaults for its create.
  const qc = page(ZONED)
  const id = newId()
  const local = {publisert: '$today', kategori: 'nyhet'}
  const templateInitial = {publisert: '$today', oppdatert: '$today'}
  const {days} = await today(ZONE, async () => E.draftNew(qc, 'sak', id, {local, templateInitial}))
  const sent = await firstCreate(qc, id)
  assert.ok(days.includes(sent.publisert as string))
  assert.equal(sent.kategori, 'nyhet')
  assert.equal(sent.oppdatert, null)
})

test("a singleton's first open: its initialValues $today is resolved", async () => {
  // DocumentPane's singleton effect: draftNew(qc, type, type, {schema: initialValues}).
  const qc = page(ZONED)
  const id = `innstillinger-${++n}`
  const {days} = await today(ZONE, async () => E.draftNew(qc, id, id, {schema: {oppdatert: '$today'}}))
  assert.ok(days.includes(held(qc, id)!.oppdatert as string))
})

test('Duplicate keeps its copy as it is: a "$today" typed into a field stays text', async () => {
  const qc = page(ZONED)
  const id = newId()
  await E.createDoc(qc, 'sak', id, {asIs: {tittel: '$today', publisert: '2026-01-01'}})
  const sent = creates.find((c) => c._id === id)!
  assert.equal(sent.tittel, '$today')
  assert.equal(sent.publisert, '2026-01-01')
})

test("a reference field's Create: the typed search text stays as typed, even \"$today\"; the template's token is resolved", async () => {
  const qc = page(ZONED)
  const id = newId()
  const {days} = await today(ZONE, () => E.createDoc(qc, 'sak', id, {
    local: {publisert: '$today', ingress: ''}, templateInitial: {ingress: 'Type summary', oppdatert: '$today'}, asIs: {title: '$today'},
  }))
  const sent = creates.find((c) => c._id === id)!
  assert.equal(sent.title, '$today')
  assert.ok(days.includes(sent.publisert as string))
  assert.equal(sent.ingress, '')
  assert.equal(sent.oppdatert, null)
})

test('"Add item" in incoming references: a $today beside the reference, in the same top field, is resolved, not stored as text', async () => {
  // IncomingReferencesInput's add: createDoc(qc, type.type, newId, addItemStart(refSchema, type.by, id, type.type, choice)).
  const schema = {fields: [{name: 'meta', type: 'object', fields: [{name: 'sak', type: 'reference'}, {name: 'dato', type: 'date'}]}]} as never
  const qc = page(ZONED)
  for (const choice of [{id: 'arrangement', value: {meta: {dato: '$today'}}}, {id: 'arrangement-mal', value: {meta: {dato: '$today'}, tittel: 'Fra mal'}}]) {
    const id = newId()
    const start = addItemStart(schema, 'meta.sak', 'sak-1', 'arrangement', choice)!
    const {days} = await today(ZONE, () => E.createDoc(qc, 'arrangement', id, start))
    const sent = creates.find((c) => c._id === id)! as {meta: {sak: string; dato: string}; tittel?: string}
    assert.equal(sent.meta.sak, 'sak-1', choice.id)
    assert.ok(days.includes(sent.meta.dato), `${choice.id}: the create holds today, not ${sent.meta.dato}`)
    assert.equal(sent.tittel, choice.id === 'arrangement' ? undefined : 'Fra mal', "the type's own start leaves the rest to Barkpark")
  }
})

test('"Add item" with the type\'s own initial values leaves a nested $today sibling for Barkpark when the zone is unknown', async () => {
  const initialValues = {meta: {dato: '$today'}, tittel: 'Nytt arrangement'}
  const schema = {
    fields: [{name: 'meta', type: 'object', fields: [{name: 'sak', type: 'reference'}, {name: 'dato', type: 'date'}]}],
    initialValues,
  } as never
  const qc = page({zoneUnknown: true})
  const id = newId()
  const start = addItemStart(schema, 'meta.sak', 'sak-1', 'arrangement', {id: 'arrangement', value: initialValues})!
  g.saveFlowLocale = () => Promise.reject(new Error('down')) // asked again, still failing
  try {
    await E.createDoc(qc, 'arrangement', id, start)
  } finally {
    delete g.saveFlowLocale
  }
  const sent = creates.find((c) => c._id === id)!
  assert.deepEqual(sent.meta, {sak: 'sak-1'})
  assert.ok(!('tittel' in sent))
})

test('"Add item" from a template sends null for omitted type defaults and keeps explicit empty values', async () => {
  const schema = {
    fields: [{name: 'meta', type: 'object', fields: [{name: 'sak', type: 'reference'}, {name: 'dato', type: 'date'}]}],
    initialValues: {meta: {dato: '$today', visible: true, rank: 1}, title: 'Ny', tags: ['ny'], summary: 'Ny', subtitle: 'Ny'},
  } as never
  const qc = page({zoneUnknown: true})
  const id = newId()
  const choice = {id: 'arrangement-mal', value: {meta: {visible: false, rank: 0}, tags: [], summary: '', subtitle: null}}
  const start = addItemStart(schema, 'meta.sak', 'sak-1', 'arrangement', choice)!
  await E.createDoc(qc, 'arrangement', id, start)
  assert.deepEqual(creates.find((c) => c._id === id), {
    _id: id, _type: 'arrangement',
    meta: {sak: 'sak-1', dato: null, visible: false, rank: 0},
    title: null, tags: [], summary: '', subtitle: null,
  })
})

test("no workspace zone: $today is UTC, as on Barkpark, not the editor's zone", async () => {
  const was = process.env.TZ
  process.env.TZ = 'Pacific/Kiritimati'
  try {
    const at = new Date('2026-11-20T10:00:00Z')
    assert.equal(new Intl.DateTimeFormat('en-CA').format(at), '2026-11-21', 'the editor is on the 21st')
    let out: Record<string, unknown> | undefined
    startValues(page({locale: 'en'}), {queryKey: ['locale']}, {schema: {publisert: '$today'}}, (v) => (out = v), at)
    assert.equal(out?.publisert, '2026-11-20', 'at once, in UTC')
  } finally {
    if (was === undefined) delete process.env.TZ
    else process.env.TZ = was
  }
})

test("a zoned workspace waits for the real zone when the server render's locale was provisional", async () => {
  g.saveFlowLocale = async () => ({...ZONED})
  try {
    const qc = page({locale: 'en', provisional: true})
    const id = newId()
    const {days} = await today(ZONE, async () => {
      E.draftNew(qc, 'sak', id, {schema: {publisert: '$today'}})
      assert.equal(held(qc, id), undefined, 'not with a guessed zone')
      for (let i = 0; i < 100 && !held(qc, id); i++) await tick(5)
    })
    assert.ok(days.includes(held(qc, id)!.publisert as string))
  } finally {
    delete g.saveFlowLocale
  }
})

test("a failed locale read: the schema's token fields are left for Barkpark to fill in its zone; a desk's or template's read UTC", async () => {
  // fetchLocale's answer when Barkpark fails (i18n.tsx): the zone is not known.
  // The held failure is asked again (a later test): here that read fails too.
  const qc = page({locale: 'en', zoneUnknown: true})
  const id = newId()
  g.saveFlowLocale = () => Promise.reject(new Error('down'))
  let sent: Record<string, unknown>
  let days: string[]
  try {
    ;({days} = await today('Etc/UTC', async () => E.draftNew(qc, 'sak', id, {schema: {publisert: '$today', tittel: 'Ny sak'}, local: {frist: '$today'}})))
    sent = await firstCreate(qc, id)
  } finally {
    delete g.saveFlowLocale
  }
  assert.equal(held(qc, id)!.publisert, undefined, 'no guessed date on screen')
  assert.ok(!('publisert' in sent), 'Barkpark fills it from the same initial values')
  assert.equal(sent.tittel, 'Ny sak')
  assert.ok(days.includes(sent.frist as string), 'only the Studio has the desk value: UTC')
})

test('a failed locale read is asked once, not retried, whatever the client\'s default', async () => {
  const was = zoneWait.ms
  zoneWait.ms = 40
  let asked = 0
  g.saveFlowLocale = () => (asked++, Promise.reject(new Error('down')))
  try {
    const qc = new QueryClient({defaultOptions: {queries: {retry: 3, retryDelay: 0}}})
    qc.setQueryData(['locale'], {locale: 'en', provisional: true})
    let out: Record<string, unknown> | undefined
    startValues(qc, {queryKey: ['locale'], queryFn: () => (g.saveFlowLocale as () => Promise<unknown>)()}, {schema: {publisert: '$today'}}, (v) => (out = v))
    for (let i = 0; i < 40 && !out; i++) await tick(5)
    await tick(20)
    assert.deepEqual(out, {}, 'left for Barkpark')
    assert.equal(asked, 1)
  } finally {
    zoneWait.ms = was
    delete g.saveFlowLocale
  }
})

// task-366549f41c97f57f: the locale read is held for the tab (staleTime: Infinity), so a held
// answer that says nothing of the zone, or one held a while, is asked again for a new document.
const NIGHT = new Date('2026-11-20T23:30:00Z') // Oslo's 21st, UTC's and New York's 20th
async function startedAt(qc: QueryClient, answer: () => Promise<unknown>) {
  let asked = 0
  let out: Record<string, unknown> | undefined
  startValues(qc, {queryKey: ['locale'], queryFn: () => (asked++, answer())}, {local: {d: '$today'}}, (v) => (out = v), NIGHT)
  for (let i = 0; i < 100 && !out; i++) await tick(5)
  return {out, asked}
}

test("after a failed locale read, the next new document asks again and resolves $today in the workspace's zone", async () => {
  const qc = page({locale: 'en', zoneUnknown: true})
  const {out, asked} = await startedAt(qc, async () => ({locale: 'en', timeZone: 'Europe/Oslo'}))
  assert.equal(asked, 1, 'asked again, no reload')
  assert.equal(out?.d, '2026-11-21', 'in Oslo, not UTC')
  assert.equal(qc.getQueryData<{timeZone?: string}>(['locale'])?.timeZone, 'Europe/Oslo', 'the answer is held for the next one')
})

test("a zone changed in the workspace: a new document after the held read's fresh window resolves $today in the new zone", async () => {
  const qc = new QueryClient()
  qc.setQueryData(['locale'], {locale: 'en', timeZone: 'America/New_York'}, {updatedAt: Date.now() - zoneFresh.ms - 1})
  const {out, asked} = await startedAt(qc, async () => ({locale: 'en', timeZone: 'Europe/Oslo'}))
  assert.equal(asked, 1)
  assert.equal(out?.d, '2026-11-21', 'in Oslo, not New York')
})

test('a fresh held zone is used at once, not asked again', async () => {
  const qc = page({locale: 'en', timeZone: 'Europe/Oslo'})
  let out: Record<string, unknown> | undefined
  let asked = 0
  startValues(qc, {queryKey: ['locale'], queryFn: () => (asked++, Promise.resolve({locale: 'en'}))}, {local: {d: '$today'}}, (v) => (out = v), NIGHT)
  assert.equal(out?.d, '2026-11-21', 'at once')
  assert.equal(asked, 0)
})

test('a held zone past its fresh window whose new read fails keeps the held zone', async () => {
  const was = zoneWait.ms
  zoneWait.ms = 40
  try {
    const qc = new QueryClient()
    qc.setQueryData(['locale'], {locale: 'en', timeZone: 'Europe/Oslo'}, {updatedAt: Date.now() - zoneFresh.ms - 1})
    const {out, asked} = await startedAt(qc, () => Promise.reject(new Error('down')))
    assert.equal(asked, 1)
    assert.equal(out?.d, '2026-11-21', 'Oslo, as last known, not UTC')
  } finally {
    zoneWait.ms = was
  }
})

test("a stale held zone whose new read answers zoneUnknown (fetchLocale's failure) keeps the held locale in the cache", async () => {
  const qc = new QueryClient()
  const good = {locale: 'nb-NO', timeZone: 'Europe/Oslo'}
  qc.setQueryData(['locale'], good, {updatedAt: Date.now() - zoneFresh.ms - 1})
  const blip = async () => ({locale: 'en', zoneUnknown: true})
  const first = await startedAt(qc, blip)
  assert.equal(first.asked, 1)
  assert.equal(first.out?.d, '2026-11-21', 'the first document: Oslo, as last known')
  assert.deepEqual(qc.getQueryData(['locale']), good, 'the Studio stays Norwegian, its zone kept')
  const second = await startedAt(qc, blip)
  assert.equal(second.out?.d, '2026-11-21', 'the next document too')
})

test('the wait is capped: a locale read that never answers still opens the new document, with the fallback', async () => {
  assert.equal(zoneWait.ms, 2000, 'about 2 s in the app')
  const was = zoneWait.ms
  zoneWait.ms = 40
  g.saveFlowLocale = () => new Promise(() => {})
  try {
    const qc = page({locale: 'en', provisional: true})
    const id = newId()
    const t0 = performance.now()
    E.draftNew(qc, 'sak', id, {schema: {publisert: '$today', tittel: 'Ny sak'}})
    for (let i = 0; i < 100 && !held(qc, id); i++) await tick(5)
    assert.ok(held(qc, id), 'opened')
    assert.ok(performance.now() - t0 < 400, 'at the cap, not after retries')
    assert.equal(held(qc, id)!.tittel, 'Ny sak')
    assert.equal(held(qc, id)!.publisert, undefined, 'left for Barkpark')
  } finally {
    zoneWait.ms = was
    delete g.saveFlowLocale
  }
})

test('offline: the new document still opens (fallback), no hang', async () => {
  const was = zoneWait.ms
  zoneWait.ms = 40
  onlineManager.setOnline(false)
  try {
    const qc = page()
    const id = newId()
    E.draftNew(qc, 'sak', id, {schema: {publisert: '$today', tittel: 'Ny sak'}})
    for (let i = 0; i < 100 && !held(qc, id); i++) await tick(5)
    assert.equal(held(qc, id)?.tittel, 'Ny sak')
  } finally {
    onlineManager.setOnline(true)
    zoneWait.ms = was
  }
})

// What cannot run here: DocumentPane (a React component) and the callers' files. Their calls are
// pinned by text, so a path that stops passing its values through draftNew/createDoc goes red.
const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('the one place, by text: draftNew and createDoc call startValues, the only writes of a new doc are there, and no caller resolves', () => {
  const edits = src('./edits.ts')
  assert.match(edits, /export function draftNew\(qc: QueryClient, type: string, id: string, start: Start\) \{\n {2}startValues\(qc, localeQuery, start, \(values\) => \{/)
  assert.match(edits, /export function createDoc\(qc: QueryClient, type: string, id: string, start: Start\): Promise<void> \{\n {2}return new Promise\(\(resolve, reject\) => startValues\(qc, localeQuery, start, \(values\) => void createNow\(/)
  assert.deepEqual(edits.match(/e\.pendingCreate = (?!undefined)\w+/g), ['e.pendingCreate = values', 'e.pendingCreate = fields'])
  assert.equal(edits.match(/createNow\(/g)?.length, 2, 'createNow: defined, and called by createDoc only')
  const pane = src('../components/DocumentPane.tsx')
  assert.match(pane, /if \(choice\) draftNew\(qcHere, pane\.type, pane\.id, choice\.id === pane\.type\s+\? \{schema: choice\.value\}\s+: \{local: choice\.value, templateInitial: schemaOf\(schemas, pane\.type\)\?\.initialValues\}\)/, 'the template= reload')
  assert.match(pane, /draftNew\(qc, pane\.type, pane\.id, \{schema: schemaOf\(schemas, pane\.type\)\?\.initialValues \?\? \{\}\}\)/, "the singleton's first open")
  assert.match(pane, /createDoc\(qc, from\._type, id, \{asIs: fields\}\)/, 'Duplicate')
  assert.match(src('../components/RefInput.tsx'), /createDoc\(qc, refType, newId, \{\s+local: [^\n]+\s+templateInitial: own \? undefined : schema\?\.initialValues,\s+asIs: q \? \{\[titleField\]: q\} : \{\},\s+\}\)/, "a reference's typed title is asIs")
  const incoming = src('../components/IncomingReferencesInput.tsx')
  assert.match(incoming, /const start = addItemStart\(refSchema, type\.by, id, type\.type, choice\)\n[^\n]*\n(?:[^\n]*\n){0,6} {4}createDoc\(qc, type\.type, newId, start\)/, '"Add item" creates with addItemStart\'s values')
  for (const file of ['./templates.ts', '../components/DocumentPane.tsx', '../components/RefInput.tsx', '../components/IncomingReferencesInput.tsx']) {
    assert.doesNotMatch(src(file), /resolveToday|startedWith|from '\.\/today'|lib\/today'/, file)
  }
})
