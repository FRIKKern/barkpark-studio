import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {METADATA_TYPE, duplicateGroupMutations, groupOf, languageOf, linkMutations, linkTranslation, lostRace, membersOf, metadataId, seedMutations, settleMutations, settled, translatedFields, translationDoc, translationRef, translationsOf, unlinkEverywhere, unlinkMutations, type GroupIo, type GroupRead, type Metadata, type TranslationRef} from './translation-group.ts'
import {sendKept, type KeptIo} from './kept-publish.ts'

type Json = string | number | boolean | null | Json[] | {[k: string]: Json}

// A group as @sanity/document-internationalization 6 stores it (a published `post` in two languages).
const sanity = (extra: Partial<Metadata> = {}): Metadata => ({
  _id: 'f0a1', _rev: 'r1', _createdAt: '2026-01-02T00:00:00Z', schemaTypes: ['post'],
  translations: [
    {_key: 'k1', _type: 'internationalizedArrayReferenceValue', language: 'nb', value: {_type: 'reference', _ref: 'post-nb', _weak: true, _strengthenOnPublish: {type: 'post'}}},
    {_key: 'k2', _type: 'internationalizedArrayReferenceValue', language: 'en', value: {_type: 'reference', _ref: 'post-en'}},
  ],
  ...extra,
})

test('translations: the schema option reads languages and the language field; a broken one leaves the type untranslated', () => {
  assert.deepEqual(translationsOf({translations: {languages: [{id: 'nb', title: 'Norsk'}, 'en', {id: 'nb', title: 'twice'}, {id: 'not a code'}, 7]}}), {languages: [{id: 'nb', title: 'Norsk'}, {id: 'en', title: 'en'}], languageField: 'language'})
  assert.equal(translationsOf({translations: {languages: ['en-GB'], languageField: 'locale'}})?.languageField, 'locale')
  assert.equal(translationsOf({translations: {languages: ['en'], languageField: 'a.b'}})?.languageField, 'language')
  for (const desk of [undefined, null, {}, {translations: true}, {translations: {languages: []}}, {translations: {languages: 'en'}}]) assert.equal(translationsOf(desk), undefined)
  // The form never draws the language field, declared hidden or not; an untranslated type's fields are untouched.
  const fields = [{name: 'title'}, {name: 'language'}]
  assert.deepEqual(translatedFields(fields, {translations: {languages: ['en']}}).fields, [{name: 'title'}, {name: 'language', hidden: true}])
  assert.deepEqual(translatedFields(fields, {orderings: []}), {fields})
  assert.equal(languageOf({language: 'en'}, translationsOf({translations: {languages: ['en']}})!), 'en')
  assert.equal(languageOf({language: ''}, translationsOf({translations: {languages: ['en']}})!), undefined)
})

test('translations: the fixture type carries the option (volume), with its language field hidden', () => {
  const volume = JSON.parse(readFileSync(new URL('../../../fixtures/barkpark-schema/volume.json', import.meta.url), 'utf8'))
  const {translations, fields} = translatedFields<{name: string; hidden?: boolean}>(volume.fields, volume.desk)
  assert.deepEqual(translations?.languages.map((l) => l.id), ['nb', 'en'])
  assert.equal(fields.find((f) => f.name === translations!.languageField)?.hidden, true)
})

test("translations: Sanity's stored group reads as its members, by either version's language key", () => {
  assert.deepEqual(membersOf(sanity()), [{language: 'nb', id: 'post-nb'}, {language: 'en', id: 'post-en'}])
  // The plugin before v4: the language is the `_key`. A draft id names its document. A second entry for a language loses.
  const old = {translations: [{_key: 'nb', value: {_type: 'reference', _ref: 'drafts.a'}}, {_key: 'en', value: {_ref: 'b'}}, {_key: 'x', language: 'en', value: {_ref: 'c'}}, {_key: 'de'}]}
  assert.deepEqual(membersOf(old), [{language: 'nb', id: 'a'}, {language: 'en', id: 'b'}])
  assert.deepEqual(membersOf(null), [])
})

test('translations: a document finds its group by id; a duplicate (a new id) is in none', () => {
  const later = sanity({_id: 'later', _createdAt: '2026-03-01T00:00:00Z'})
  assert.equal(groupOf([later, sanity()], 'post-en')?._id, 'f0a1') // named by two: the oldest
  assert.equal(groupOf([sanity()], 'post-en-copy'), undefined)
  assert.equal(metadataId('post-nb'), metadataId('post-nb')) // two browsers starting one group write one document
})

test('translations: creating links the new document in one fenced write, in the stored shape', () => {
  assert.deepEqual(translationDoc({_id: 'drafts.post-nb', _rev: 'x', _type: 'post', title: 'Hei', slug: {current: 'hei'}, language: 'nb'}, 'new', 'post', 'language', 'de'), {_id: 'new', _type: 'post', title: 'Hei', slug: {current: 'hei'}, language: 'de'})
  const [patch, publish] = linkMutations(sanity(), {id: 'post-nb', language: 'nb'}, {id: 'new', language: 'de'}, 'post', ['s', 'n']) as [{patch: {id: string; type: string; ifRevisionID: string; set: {translations: TranslationRef[]}}}, unknown]
  assert.equal(patch.patch.ifRevisionID, 'r1') // a second editor's link first refuses this one, whole
  assert.deepEqual([patch.patch.id, patch.patch.type], ['f0a1', METADATA_TYPE])
  assert.deepEqual(patch.patch.set.translations, [...sanity().translations!, {_key: 'n', _type: 'internationalizedArrayReferenceValue', language: 'de', value: {_type: 'reference', _ref: 'new', _weak: true, _strengthenOnPublish: {type: 'post'}}}])
  assert.deepEqual(publish, {publish: {id: 'f0a1', type: METADATA_TYPE}})
  // An entry whose document is gone is replaced, never doubled; the source's own entry is put back if lost.
  const replaced = linkMutations(sanity(), {id: 'post-nb', language: 'nb'}, {id: 'en2', language: 'en'}, 'post', ['s', 'n']) as [{patch: {set: {translations: TranslationRef[]}}}]
  assert.deepEqual(membersOf(replaced[0].patch.set), [{language: 'nb', id: 'post-nb'}, {language: 'en', id: 'en2'}])
  const lost = linkMutations(sanity({translations: sanity().translations!.slice(1)}), {id: 'post-nb', language: 'nb'}, {id: 'de1', language: 'de'}, 'post', ['s', 'n']) as [{patch: {set: {translations: TranslationRef[]}}}]
  assert.deepEqual(membersOf(lost[0].patch.set), [{language: 'en', id: 'post-en'}, {language: 'nb', id: 'post-nb'}, {language: 'de', id: 'de1'}])
  // A group of the plugin before v4 keeps its shape.
  const keyed = linkMutations({_id: 'm', _rev: 'r', translations: [{_key: 'nb', value: {_type: 'reference', _ref: 'a'}}]}, {id: 'a', language: 'nb'}, {id: 'b', language: 'en'}, 'post', ['s', 'n']) as [{patch: {set: {translations: {_key: string; language?: string}[]}}}]
  assert.deepEqual(keyed[0].patch.set.translations.map((e) => [e._key, e.language]), [['nb', undefined], ['en', undefined]])
  // A new group starts as its source alone, a write that changes nothing when sent twice.
  assert.deepEqual(seedMutations('translations-a', 'a', 'nb', 'post', 'k'), [
    {createIfNotExists: {_id: 'translations-a', _type: METADATA_TYPE, schemaTypes: ['post'], translations: [{_key: 'k', _type: 'internationalizedArrayReferenceValue', language: 'nb', value: {_type: 'reference', _ref: 'a', _weak: true, _strengthenOnPublish: {type: 'post'}}}]}},
    {publish: {id: 'translations-a', type: METADATA_TYPE}},
  ])
})

test('translations: unlinking takes one member out; a group left with one member goes', () => {
  const three = sanity({translations: [...sanity().translations!, {_key: 'k3', language: 'de', value: {_type: 'reference', _ref: 'post-de'}}]})
  const [patch, then] = unlinkMutations(three, 'post-en') as [{patch: {ifRevisionID: string; set: {translations: TranslationRef[]}}}, unknown]
  assert.equal(patch.patch.ifRevisionID, 'r1')
  assert.deepEqual(membersOf(patch.patch.set), [{language: 'nb', id: 'post-nb'}, {language: 'de', id: 'post-de'}])
  assert.deepEqual(then, {publish: {id: 'f0a1', type: METADATA_TYPE}})
  assert.deepEqual((unlinkMutations(sanity(), 'post-en') as unknown[])[1], {delete: {id: 'f0a1', type: METADATA_TYPE}})
  assert.equal(unlinkMutations(sanity(), 'someone-else'), null)
  assert.equal(lostRace('mutate 412: {"error":{"code":"precondition_failed"}}'), true)
  assert.equal(lostRace('mutate 500: {"error":{}}'), false)
})

test('translations: Duplicate with translations copies every member and links the copies as one new group', () => {
  const members = [
    {language: 'nb', doc: {_id: 'drafts.post-nb', _rev: 'x', _type: 'post', _publishedId: 'post-nb', title: 'Hei', language: 'nb'}},
    {language: 'en', doc: {_id: 'post-en', _rev: 'y', _type: 'post', title: 'Hi', language: 'en'}},
  ]
  const writes = duplicateGroupMutations(members, ['c-nb', 'c-en'], 'post', ['k1', 'k2']) as [{create: unknown}, {create: unknown}, {createIfNotExists: Metadata & {_type: string}}, unknown]
  // Each copy keeps its content and language, under its new id; no system field travels.
  assert.deepEqual(writes[0], {create: {title: 'Hei', language: 'nb', _id: 'c-nb', _type: 'post'}})
  assert.deepEqual(writes[1], {create: {title: 'Hi', language: 'en', _id: 'c-en', _type: 'post'}})
  // One new group in Sanity's stored shape, naming the copies only (the originals keep their own group).
  const meta = writes[2].createIfNotExists
  assert.deepEqual([meta._id, meta._type, meta.schemaTypes], [metadataId('c-nb'), METADATA_TYPE, ['post']])
  assert.deepEqual(membersOf(meta), [{language: 'nb', id: 'c-nb'}, {language: 'en', id: 'c-en'}])
  assert.deepEqual(meta.translations![1], {_key: 'k2', _type: 'internationalizedArrayReferenceValue', language: 'en', value: {_type: 'reference', _ref: 'c-en', _weak: true, _strengthenOnPublish: {type: 'post'}}})
  assert.deepEqual(writes[3], {publish: {id: metadataId('c-nb'), type: METADATA_TYPE}})
  assert.equal(writes.length, 4)
  // A lone document is no group; ids and keys must line up with the members.
  assert.throws(() => duplicateGroupMutations(members.slice(0, 1), ['c-nb'], 'post', ['k1']))
  assert.throws(() => duplicateGroupMutations(members, ['c-nb'], 'post', ['k1', 'k2']))
})

// R6 P2 (I6014): a link's write and its reviewed publish are two requests (lib/kept-publish.ts).
// A refused publish leaves the new document and the metadata's draft behind; the next fenced
// write (fenced on the published revision, landing on the draft) was refused (412) every time.
// A Barkpark small enough to show it: drafts first, fences on the row a patch lands on, a
// publish only with its review of the stored draft (or of the create in the same request).
type Row = Record<string, unknown> & {_id: string; _type: string; _rev: string}
function fakeBarkpark() {
  const pub = new Map<string, Row>()
  const draft = new Map<string, Row>()
  let n = 0
  const rev = () => `r${++n}`
  const refusals: Response[] = []
  const no = (status: number, code: string) => Response.json({error: {code}}, {status})
  const io: KeptIo = {
    review: async ({id, create}) => {
      const refused = refusals.shift()
      if (refused) return refused
      if (create) return pub.has(id) ? no(409, 'conflict') : Response.json({review: `signed:${id}:create`})
      const d = draft.get(id)
      return d ? Response.json({review: `signed:${id}:${d._rev}`}) : no(404, 'not_found')
    },
    send: async (mutations) => {
      const [p, d] = [new Map(pub), new Map(draft)]
      const born = new Set<string>()
      const results: Json[] = []
      for (const m of mutations as Record<string, Record<string, unknown>>[]) {
        const [verb, body] = Object.entries(m)[0]!
        const id = (body._id ?? body.id) as string
        if (verb === 'create' || verb === 'createIfNotExists') {
          if (p.has(id) || d.has(id)) {
            if (verb === 'create') return no(409, 'conflict')
            continue
          }
          d.set(id, {...(body as Row), _rev: rev()})
          born.add(id)
          results.push({id, operation: 'create', document: d.get(id)! as unknown as Json})
        } else if (verb === 'patch') {
          const base = d.get(id) ?? p.get(id)
          if (!base) return no(404, 'not_found')
          if (body.ifRevisionID && body.ifRevisionID !== base._rev) return no(412, 'rev_mismatch')
          d.set(id, {...base, ...(body.set as object), _rev: rev()})
          results.push({id, operation: 'patch'})
        } else if (verb === 'publish') {
          const row = d.get(id)
          const signed = (body.publishApproval as {review?: string} | undefined)?.review
          if (!row) return no(404, 'not_found')
          if (signed !== `signed:${id}:${born.has(id) ? 'create' : row._rev}`) return no(signed ? 409 : 428, signed ? 'publish_review_stale' : 'publish_approval_required')
          p.set(id, {...row, _rev: rev()})
          d.delete(id)
          results.push({id, operation: 'publish'})
        } else if (verb === 'delete') {
          p.delete(id)
          d.delete(id)
        }
      }
      ;[pub, draft].forEach((to, i) => (to.clear(), [p, d][i]!.forEach((v, k) => to.set(k, v))))
      return Response.json({results})
    },
  }
  const writes: Json[][] = []
  const group = (id: string): GroupIo<{results: {id: string; document?: Row}[]}> => {
    const write = async (mutations: Json[]) => {
      writes.push(mutations)
      const res = await sendKept(mutations, io)
      if (!res.ok) throw new Error(`mutate ${res.status}: ${await res.text()}`)
      return (await res.json()) as {results: {id: string; document?: Row}[]}
    }
    return {
      write,
      settle: (metaId) => write(settleMutations(metaId)),
      read: async () => {
        const metas = [...pub.values()].filter((m) => m._type === METADATA_TYPE && membersOf(m as unknown as Metadata).some((x) => x.id === id)) as unknown as Metadata[]
        const alive = metas.flatMap((m) => membersOf(m).map((x) => x.id)).filter((x) => pub.has(x) || draft.has(x))
        return {metas, alive, stranded: metas.filter((m) => draft.has(m._id)).map((m) => m._id)}
      },
    }
  }
  return {pub, draft, refusals, writes, group, no}
}

test('R6 P2: a link whose reviewed publish was refused is settled on the retry: no 412 loop, the earlier translation is the one', async () => {
  const bp = fakeBarkpark()
  bp.pub.set('a', {_id: 'a', _type: 'post', _rev: 'a1', language: 'nb'})
  let k = 0
  const plan = {id: 'a', from: 'nb', type: 'post', language: 'en', tries: 4, key: () => `k${++k}`, newId: () => `t${++k}`, doc: (newId: string) => ({_id: newId, _type: 'post', language: 'en'}) as Json}
  // The group starts (seed: created and published in one request), then the link's publish review is refused.
  bp.pub.set('translations-a', {_id: 'translations-a', _type: METADATA_TYPE, _rev: 'm1', translations: [translationRef('nb', 'a', 'post', 'k0')] as unknown as Json[]})
  bp.refusals.push(bp.no(403, 'publish_not_permitted'))
  await assert.rejects(linkTranslation(bp.group('a'), plan), /mutate 403/)
  // Left behind: the new document and the metadata's draft that links it; published, the group as it was.
  const stranded = [...bp.draft.keys()]
  assert.equal(stranded.length, 2)
  assert.ok(bp.draft.has('translations-a'))
  assert.equal(membersOf(bp.pub.get('translations-a') as unknown as Metadata).length, 1)
  assert.deepEqual((await bp.group('a').read()).stranded, ['translations-a'])

  // The editor asks again: the first fenced write loses (412), the second attempt settles the draft first.
  bp.writes.length = 0
  const got = await linkTranslation(bp.group('a'), plan)
  const first = stranded.find((x) => x !== 'translations-a')!
  assert.deepEqual(got, {id: first, created: false})
  assert.deepEqual(membersOf(bp.pub.get('translations-a') as unknown as Metadata), [{language: 'nb', id: 'a'}, {language: 'en', id: first}])
  assert.ok(!bp.draft.has('translations-a'))
  // One lost write, one settle (a reviewed publish), then nothing more.
  assert.deepEqual(bp.writes.map((w) => w.map((m) => Object.keys(m as object)[0])), [['create', 'patch', 'publish'], ['publish']])
  // The lost write's own new document was never kept (one transaction).
  assert.deepEqual([...bp.draft.keys()], [first])
})

test('R6 P2: settling publishes only stranded metadata, reads again, and throws a refusal unless another editor settled it', async () => {
  const meta = sanity()
  const calls: string[] = []
  const io = (after: GroupRead, fail?: Error): GroupIo<null> => ({read: async () => (calls.push('read'), after), write: async () => null, settle: async (id) => (calls.push(`settle ${id}`), fail && Promise.reject(fail))})
  const plain: GroupRead = {metas: [meta], alive: ['post-nb', 'post-en'], stranded: []}
  assert.equal(await settled(plain, io(plain)), plain)
  assert.deepEqual(calls, [])
  const left: GroupRead = {...plain, stranded: ['f0a1']}
  assert.equal(await settled(left, io(plain)), plain)
  assert.deepEqual(calls, ['settle f0a1', 'read'])
  calls.length = 0
  // Refused, and still stranded: the refusal is the answer (never a loop of 412s).
  await assert.rejects(settled(left, io(left, new Error('mutate 502: no review'))), /mutate 502/)
  // Refused because another editor published it first: the group as read.
  assert.equal(await settled(left, io(plain, new Error('mutate 404'))), plain)
})

test('R6 P2: an unlink whose publish was refused is settled on the retry and counts as removed', async () => {
  const bp = fakeBarkpark()
  for (const x of ['a', 'b', 'c']) bp.pub.set(x, {_id: x, _type: 'post', _rev: `${x}1`})
  bp.pub.set('g', {_id: 'g', _type: METADATA_TYPE, _rev: 'm1', translations: [translationRef('nb', 'a', 'post', 'k1'), translationRef('en', 'b', 'post', 'k2'), translationRef('de', 'c', 'post', 'k3')] as unknown as Json[]})
  bp.refusals.push(bp.no(502, 'bad_gateway'))
  await assert.rejects(unlinkEverywhere(bp.group('b'), 'b', 4), /mutate 502/)
  assert.ok(bp.draft.has('g'))
  assert.equal(await unlinkEverywhere(bp.group('b'), 'b', 4), true)
  assert.deepEqual(membersOf(bp.pub.get('g') as unknown as Metadata).map((m) => m.id), ['a', 'c'])
  assert.ok(!bp.draft.has('g'))
})
