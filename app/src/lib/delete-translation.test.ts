import assert from 'node:assert/strict'
import {register} from 'node:module'
import {test} from 'node:test'
import {QueryClient} from '@tanstack/react-query'

register('./save-flow.hooks.mjs', import.meta.url)
const {deleteTranslated} = await import('./translations.ts')
const {refusedReferrers} = await import('./bulk.ts')
const doc = {_id: 'en', _publishedId: 'en', _type: 'post', _draft: false, _rev: 'r1', _updatedAt: ''}
const group = {id: 'languages', type: 'translation.metadata'}
const groupOnly = [group]
const page = {id: 'home', type: 'page'}
const meta = {_id: group.id, _type: group.type, _rev: 'r2', translations: ['en', 'nb'].map((id) => ({_key: id, value: {_ref: id}}))}

// Run the real delete and unlink against a two-language group. Removing one member
// deletes its metadata. An ordinary page still blocks deletion after that write.
function server(referrers: unknown, unreadable = false) {
  const state = {calls: [] as string[], group: structuredClone(meta) as typeof meta | null}
  const refusal = {error: {code: 'document_referenced', details: {referrers}}}
  const onlyGroup = Array.isArray(referrers) && referrers.length && referrers.every((r) => r?.id === group.id)
  const fetch = async (_page: string, url: string, init: {body: string}) => {
    if (url.includes('/data/query/')) {
      if (unreadable) return new Response(null, {status: 503})
      const raw = new URL(url, 'http://localhost').searchParams.get('perspective') === 'raw'
      return Response.json({result: raw ? [{_id: 'en'}, {_id: 'nb'}] : [state.group]})
    }
    const {mutations} = JSON.parse(init.body)
    if (mutations[0].delete?.id === doc._publishedId) {
      state.calls.push('delete')
      if (state.group || !onlyGroup) return Response.json(refusal, {status: 409})
    } else {
      state.calls.push('unlink')
      assert.equal(mutations[0].patch.id, group.id)
      assert.deepEqual(mutations[0].patch.set.translations, meta.translations.slice(1))
      assert.equal(mutations[1].delete.id, group.id)
      state.group = null
    }
    return Response.json({results: []})
  }
  Object.assign(globalThis, {saveFlowServer: {fetch}})
  return state
}

for (const [name, refs, unreadable] of [
  ['an ordinary page', [page]],
  ['both the group and a page', [group, page]],
  ['no names', undefined],
  ['an empty list', []],
  ['an unreadable entry', [group, null]],
  ['metadata without an id', [{type: group.type}]],
  ['a different metadata document', [{...group, id: 'other'}]],
  ['a failed group read', groupOnly, true],
] as const) {
  test(`delete refused by ${name} keeps both translations linked`, async () => {
    const state = server(refs, unreadable)
    await assert.rejects(deleteTranslated(new QueryClient(), doc, true), /document_referenced/)
    assert.deepEqual(state.calls, ['delete'])
    assert.deepEqual(state.group, meta)
  })
}

test('only the translation group blocks deletion — unlink and retry once', async () => {
  const state = server(groupOnly)
  await deleteTranslated(new QueryClient(), doc, true)
  assert.deepEqual(state.calls, ['delete', 'unlink', 'delete'])
  assert.equal(state.group, null)
})

const without = (m: typeof meta, id: string) => ({...m, translations: m.translations.filter((e) => e.value._ref !== id)})
const languages = ['en', 'nb', 'de']
const made = (id: string) => ({...meta, _id: id, translations: languages.map((x) => ({_key: x, value: {_ref: x}}))})

type Groups = Map<string, typeof meta>
type Hooks = {ids?: string[]; onRead?: (n: number, published: Groups, drafts: Groups) => void; onDelete?: (n: number, published: Groups, drafts: Groups) => {id: string; type: string}[]}

// Barkpark with published groups of three languages. Taking one out is stored as a draft and
// published in a second step, which answers with the next status in `answers` (0: it goes
// through). `onRead` runs before each read of the groups, so another editor can act in between.
// `onDelete` runs before each answer to a deletion and gives what else refers to the document.
function threeLanguages(answers: number[], {ids = [group.id], onRead, onDelete}: Hooks = {}) {
  const published = new Map(ids.map((id) => [id, made(id)]))
  const drafts = new Map<string, typeof meta>()
  const calls: string[] = []
  const naming = () => [...published.values()].filter((m) => without(m, doc._id).translations.length < m.translations.length)
  const refused = (status: number, code: string, details?: unknown) => Response.json({error: {code, details}}, {status})
  let reads = 0
  let deletes = 0
  const fetch = async (_page: string, url: string, init: {body: string}) => {
    if (url.includes('/data/query/')) {
      const params = new URL(url, 'http://localhost').searchParams
      if (params.get('perspective') === 'raw') {
        const asked: string[] = JSON.parse(params.get('$ids')!)
        return Response.json({result: asked.filter((id) => languages.includes(id) || drafts.has(id.replace(/^drafts\./, ''))).map((_id) => ({_id}))})
      }
      onRead?.(++reads, published, drafts)
      return Response.json({result: naming()})
    }
    if (url.includes('/publish-review/')) {
      const status = answers.shift()
      calls.push(status ? `publish ${status}` : 'publish')
      return status ? refused(status, 'publish_failed') : Response.json({review: 'signed'})
    }
    const {mutations} = JSON.parse(init.body) as {mutations: {delete?: {id: string}; publish?: {id: string}; patch?: {id: string; ifRevisionID: string; set: Pick<typeof meta, 'translations'>}}[]}
    if (mutations[0]!.delete) {
      assert.equal(mutations[0]!.delete.id, doc._publishedId)
      calls.push('delete')
      const others = onDelete?.(++deletes, published, drafts) ?? []
      const referrers = [...naming().map((m) => ({id: m._id, type: m._type})), ...others]
      return referrers.length ? refused(409, 'document_referenced', {referrers}) : Response.json({results: []})
    }
    if (mutations[0]!.patch) calls.push('unlink')
    const stored = (id: string) => drafts.get(id) ?? published.get(id)!
    if (mutations.some((m) => m.patch && stored(m.patch.id)._rev !== m.patch.ifRevisionID)) return refused(412, 'revision_mismatch')
    for (const m of mutations) {
      if (m.patch) drafts.set(m.patch.id, {...stored(m.patch.id), ...m.patch.set, _rev: 'r3'})
      if (m.publish) (published.set(m.publish.id, stored(m.publish.id)), drafts.delete(m.publish.id))
    }
    return Response.json({results: []})
  }
  Object.assign(globalThis, {saveFlowServer: {fetch}})
  return {calls, published, drafts, members: (id: string) => published.get(id)?.translations.map((e) => e.value._ref)}
}

test('three languages: the group is published on the second try in the same run — the document is deleted', async () => {
  const bp = threeLanguages([409])
  await deleteTranslated(new QueryClient(), doc, true)
  assert.deepEqual(bp.calls, ['delete', 'unlink', 'publish 409', 'publish', 'delete'])
  assert.deepEqual(bp.members(group.id), ['nb', 'de'])
  assert.equal(bp.drafts.size, 0)
})

test('three languages: publishing the group fails, the person deletes again — the document is deleted', async () => {
  const bp = threeLanguages([502])
  await assert.rejects(deleteTranslated(new QueryClient(), doc, true), /mutate 502/)
  assert.deepEqual(bp.members(group.id), ['en', 'nb', 'de'])
  await deleteTranslated(new QueryClient(), doc, true)
  assert.deepEqual(bp.calls, ['delete', 'unlink', 'publish 502', 'delete', 'unlink', 'publish', 'delete'])
  assert.deepEqual(bp.members(group.id), ['nb', 'de'])
  assert.equal(bp.drafts.size, 0)
})

test('two named groups: one is published, the other on the second try — the document is deleted', async () => {
  const bp = threeLanguages([0, 409], {ids: [group.id, 'more']})
  await deleteTranslated(new QueryClient(), doc, true)
  assert.deepEqual(bp.calls, ['delete', 'unlink', 'publish', 'publish 409', 'publish', 'delete'])
  assert.deepEqual([bp.members(group.id), bp.members('more')], [['nb', 'de'], ['nb', 'de']])
})

test('another editor takes the document out of the group between two tries — the document is deleted', async () => {
  const bp = threeLanguages([409], {
    onRead: (n, published, drafts) => {
      if (n === 2) (published.set(group.id, without(published.get(group.id)!, doc._id)), drafts.clear())
    },
  })
  await deleteTranslated(new QueryClient(), doc, true)
  assert.deepEqual(bp.calls, ['delete', 'unlink', 'publish 409', 'delete'])
  assert.deepEqual(bp.members(group.id), ['nb', 'de'])
})

test('the first read finds no group — nothing is written and the refusal is shown', async () => {
  const bp = threeLanguages([], {onRead: (_n, published) => published.clear()})
  await assert.rejects(deleteTranslated(new QueryClient(), doc, true), /document_referenced/)
  assert.deepEqual(bp.calls, ['delete'])
  assert.equal(bp.drafts.size, 0)
})

test('another group appears between two tries — it is left alone and the refusal is shown', async () => {
  const other = {...meta, _id: 'other'}
  const bp = threeLanguages([409], {onRead: (n, published) => void (n === 2 && published.set(other._id, other))})
  await assert.rejects(deleteTranslated(new QueryClient(), doc, true), /document_referenced/)
  assert.deepEqual(bp.calls, ['delete', 'unlink', 'publish 409'])
  assert.deepEqual(bp.published.get(other._id), other)
  assert.deepEqual([...bp.drafts.keys()], [group.id])
  assert.deepEqual(bp.members(group.id), ['en', 'nb', 'de'])
})

// The refusal shown is the one that names exactly `ids`.
const refusedBy = (...ids: string[]) => (err: unknown) => {
  assert.deepEqual(refusedReferrers((err as Error).message)?.map((r) => r.id), ids)
  return true
}

// The calls up to the second deletion when the first group's publish is refused once and then
// goes through, and another editor puts the document in a new group just before the third read,
// which finds only that one. The first refusal does not name it, so the deletion is asked again.
const askedAgain = ['delete', 'unlink', 'publish 409', 'publish', 'delete']

test('another group appears once the document is out of the first — the new refusal names it and the document is deleted', async () => {
  const other = made('other')
  const atSecondDelete: unknown[] = []
  const bp = threeLanguages([409], {
    onRead: (n, published) => void (n === 3 && published.set(other._id, other)),
    onDelete: (n, published, drafts) => {
      if (n === 2) atSecondDelete.push(published.get(other._id), drafts.size)
      return []
    },
  })
  await deleteTranslated(new QueryClient(), doc, true)
  assert.deepEqual(bp.calls, [...askedAgain, 'unlink', 'publish', 'delete'])
  assert.deepEqual(atSecondDelete, [other, 0])
  assert.deepEqual([bp.members(group.id), bp.members(other._id)], [['nb', 'de'], ['nb', 'de']])
  assert.equal(bp.drafts.size, 0)
})

test('another group appears just before the second deletion — the new refusal names it and the document is deleted', async () => {
  const other = made('other')
  const bp = threeLanguages([], {
    onDelete: (n, published) => {
      if (n === 2) published.set(other._id, other)
      return []
    },
  })
  await deleteTranslated(new QueryClient(), doc, true)
  assert.deepEqual(bp.calls, ['delete', 'unlink', 'publish', 'delete', 'unlink', 'publish', 'delete'])
  assert.deepEqual([bp.members(group.id), bp.members(other._id)], [['nb', 'de'], ['nb', 'de']])
  assert.equal(bp.drafts.size, 0)
})

test('the new refusal names the other group and a page — the group is left alone and that refusal is shown', async () => {
  const other = made('other')
  const bp = threeLanguages([409], {
    onRead: (n, published) => void (n === 3 && published.set(other._id, other)),
    onDelete: (n) => (n === 2 ? [page] : []),
  })
  await assert.rejects(deleteTranslated(new QueryClient(), doc, true), refusedBy(other._id, page.id))
  assert.deepEqual(bp.calls, askedAgain)
  assert.deepEqual(bp.published.get(other._id), other)
  assert.equal(bp.drafts.size, 0)
})

// The other group's publish is refused once too. A third group comes before the fifth read
// (the other still holds the document) or the sixth (it does not any more).
for (const [when, at, shown, more, left] of [
  ['while the other holds the document', 5, 'other', ['unlink', 'publish 409'], ['en', 'nb', 'de']],
  ['once the document is out of the other', 6, 'third', ['unlink', 'publish 409', 'publish', 'delete'], ['nb', 'de']],
] as const) {
  test(`a third group appears ${when} — it is left alone and the latest refusal is shown`, async () => {
    const other = made('other')
    const third = made('third')
    const bp = threeLanguages([409, 0, 409], {
      onRead: (n, published) => {
        if (n === 3) published.set(other._id, other)
        if (n === at) published.set(third._id, third)
      },
    })
    await assert.rejects(deleteTranslated(new QueryClient(), doc, true), refusedBy(shown))
    assert.deepEqual(bp.calls, [...askedAgain, ...more])
    assert.deepEqual(bp.members(other._id), left)
    assert.deepEqual(bp.published.get(third._id), third)
    assert.ok(!bp.drafts.has(third._id))
  })
}

for (const [when, at, first, again] of [
  ['the group is stored', 2, ['delete', 'unlink', 'publish 409'], ['delete', 'unlink', 'publish', 'delete']],
  ['the group is published', 3, ['delete', 'unlink', 'publish 409', 'publish'], ['delete']],
] as const) {
  test(`a read fails after ${when} — the refusal is shown and deleting again goes on`, async () => {
    const bp = threeLanguages([409], {
      onRead: (n) => {
        if (n === at) throw new Error('offline')
      },
    })
    await assert.rejects(deleteTranslated(new QueryClient(), doc, true), refusedBy(group.id))
    assert.deepEqual(bp.calls, first)
    await deleteTranslated(new QueryClient(), doc, true)
    assert.deepEqual(bp.calls, [...first, ...again])
    assert.deepEqual(bp.members(group.id), ['nb', 'de'])
  })
}
