// A refused slug query (task-eee5e04cf67a1b23) or a network failure (task-c76a951e5e5f1e8d)
// holds the footer's Publish and «Publish selected» with the same field-specific message.
// A "taken" answer still blocks publish and a "free" answer allows it.
// lib/edits.ts and lib/slug-unique.ts against a Barkpark kept in memory (save-flow.hooks.mjs).
import {test, after} from 'node:test'
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {QueryClient} from '@tanstack/react-query'
register('./save-flow.hooks.mjs', import.meta.url)
Object.defineProperty(globalThis.navigator, 'onLine', {value: true, configurable: true})

/** How the slug query goes: a normal answer, a refusal, or a network failure. */
let slugQuery: 'ok' | 503 | 'throw' = 'ok'
/** The ids a publish was sent for. */
const published: string[] = []
;(globalThis as Record<string, unknown>).saveFlowServer = {
  read: async () => null,
  fetch: async (_page: string, url: string, init: {body?: string}) => {
    if (url.startsWith('/v1/data/query/')) {
      if (slugQuery === 'throw') throw new TypeError('fetch failed')
      if (slugQuery !== 'ok') return {ok: false, status: slugQuery, json: async () => ({error: {code: 'unavailable', message: 'Service Unavailable'}})}
      const documents = decodeURIComponent(url).includes('opptatt') ? [{_id: 'drafts.annen', _publishedId: 'annen', _type: 'side', lenke: {current: 'opptatt'}}] : []
      return {ok: true, status: 200, json: async () => ({result: {documents}})}
    }
    // I6014: Barkpark's publish review of the stored draft.
    if (url.includes('/publish-review/')) {
      const {id, type} = JSON.parse(init.body!) as {id: string; type: string}
      return {ok: true, status: 200, json: async () => ({id, type, draftRevision: 'r1', draftHash: 'h', publishedRevision: null, diffDigest: 'd', before: null, result: {title: id, content: {}}, review: `signed:${id}`})}
    }
    const m = (JSON.parse(init.body!).mutations as {publish?: {id: string}}[]).at(-1)!
    const id = m.publish!.id
    published.push(id)
    const document = {_id: id, _publishedId: id, _type: 'side', _rev: 'p1', _draft: false, _hasPublished: true}
    return {ok: true, status: 200, json: async () => ({transactionId: 'p1', results: [{id, operation: 'publish', document}]})}
  },
}
const E = await import('./edits.ts')
E.setKeepScope('s')
after(() => E.forgetEdits())
const {slugsTakenAmong} = await import('./slug-unique.ts')
const {runBulk, checkedReview} = await import('./bulk-publish.ts')

const schema = {name: 'side', title: 'Side', fields: [{name: 'tittel', title: 'Tittel', type: 'string'}, {name: 'lenke', title: 'Lenke', type: 'slug'}]}
const draft = (id: string, slug: string) => ({_id: `drafts.${id}`, _publishedId: id, _type: 'side', _rev: 'r1', _draft: true, _hasPublished: false, tittel: id, lenke: {current: slug}})
type Draft = ReturnType<typeof draft>
const client = (docs: Draft[]) => {
  const qc = new QueryClient()
  qc.setQueryData(['schemas'], [schema])
  for (const d of docs) qc.setQueryData(['doc', d._publishedId], d)
  return qc
}
/** The footer's Publish: reviewed, the reviewed revision checked, the review confirmed ("published", or its refusal's words). */
async function footer(d: Draft) {
  published.length = 0
  // As the footer's review dialog does (bulk-publish.ts checkedReview): the review is offered only
  // once the exact revision it reviewed passes its slug ask and rules; then the confirmed review goes.
  const qc = client([d])
  const judge = {conditions: undefined, schemaFor: () => schema, rulesFor: () => [], t: (s: string) => s, readDoc: async () => d, readRef: async () => null}
  const said = await checkedReview(qc, d as never, {} as never, judge as never, (s) => s)
    .then(async (review) => review && E.publishReviewed(qc, review))
    .then(() => 'published', (e: Error) => e.message)
  return {said, published: [...published]}
}
/** «Publish selected» on these drafts, as BulkBar wires it (the whole draft read, the slugs asked once). */
async function bulk(docs: Draft[]) {
  published.length = 0
  const qc = client(docs)
  const judge = {
    conditions: undefined,
    schemaFor: () => schema,
    rulesFor: () => [],
    nameOf: (d: Draft) => d.tittel,
    readDoc: async (_type: string, id: string) => qc.getQueryData(['doc', id]),
    readRef: async () => null,
    slugsAmong: (ds: Draft[]) => slugsTakenAmong(qc, ds as never, () => schema as never),
  }
  const outcomes = await runBulk(qc, 'publish', docs as never, {} as never, {judge: judge as never, at: () => {}, t: (s) => s, review: async () => true})
  return {outcomes, published: [...published]}
}

test('a slug Barkpark says is free publishes, and one it says is taken is refused in the same words (as on main): footer and Publish selected', async () => {
  slugQuery = 'ok'
  assert.deepEqual(await footer(draft('fri', 'ledig')), {said: 'published', published: ['fri']})
  assert.deepEqual(await footer(draft('tatt', 'opptatt')), {said: 'Lenke: Slug is already in use', published: []})
  assert.deepEqual(await bulk([draft('fri', 'ledig'), draft('tatt', 'opptatt')]), {outcomes: [{kind: 'done'}, {kind: 'failed', doc: 'tatt', reason: 'Lenke: Slug is already in use'}], published: ['fri']})
})

for (const [query, scenario] of [[503, 'Barkpark refuses'], ['throw', 'that throws on the network']] as const) {
  test(`a slug query ${scenario} holds the publish and says the slug could not be checked: no publish is sent (footer and Publish selected)`, async () => {
    slugQuery = query
    try {
      const single = await footer(draft('ukjent', 'ledig'))
      // When the shared query fails, each publish checks its own slug.
      const selected = await bulk([draft('a', 'ledig'), draft('b', 'opptatt')])
      const reason = 'Lenke: Slug could not be checked. Try again.'
      assert.deepEqual({single, selected}, {
        single: {said: reason, published: []},
        selected: {outcomes: [{kind: 'failed', doc: 'a', reason}, {kind: 'failed', doc: 'b', reason}], published: []},
      })
    } finally {
      slugQuery = 'ok'
    }
  })
}
