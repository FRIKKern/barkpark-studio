import {queryOptions, type QueryClient} from '@tanstack/react-query'
import {createServerFn} from '@tanstack/react-start'
import {bpFetch, dataset} from '../server/barkpark'
import {onlyGroupLink, refusedReferrers} from './bulk'
import {docQuery, type Doc} from './data'
import {withCopyNulls} from './create-nulls'
import {deleteDoc, flush, mutate, whenSaved} from './edits'
import {METADATA_TYPE, duplicateGroupMutations, languageOf, linkTranslation, membersOf, settleMutations, translationDoc, translationsIn, unlinkEverywhere, type GroupIo, type GroupRead, type Metadata, type TranslationConfig} from './translation-group'

export {translationsIn} from './translation-group'

// Document translations (lib/translation-group.ts has the shape and the writes). A group's
// links live in one `translation.metadata` document, schemaless here as the studio's tasks
// and comments are (Barkpark stores it, draws no edges from it, so it never blocks a delete),
// read by Sanity's own query and written in one transaction with the document it links.

type Json = string | number | boolean | null | Json[] | {[k: string]: Json}

/** What the menu reads (translation-group.ts GroupRead): the metadata documents that name `id`, which of their members still exist, and which of them a refused publish left as a draft. */
export type Group = GroupRead

// Never a read shared from up to 0.5 s ago (bpFetch's dedupe): a group is read right after a
// write to it (ours, or one a live frame announced), and a shared read from before that write
// showed the menu a translation as missing that had just been linked.
async function groq<T>(query: string, params: Record<string, unknown>, perspective: 'published' | 'raw'): Promise<T> {
  const qs = new URLSearchParams({query, perspective})
  for (const [k, v] of Object.entries(params)) qs.set(`$${k}`, JSON.stringify(v))
  const res = await bpFetch(`/v2025-02-19/data/query/${dataset()}?${qs}`, {}, undefined, {fresh: true})
  if (!res.ok) throw new Error(`Could not read the translations (${res.status})`)
  return ((await res.json()) as {result: T}).result
}

const fetchGroup = createServerFn({method: 'GET'})
  .validator((d: {id: string}) => d)
  .handler(async ({data}) => {
    // The plugin's own lookup (its useTranslationMetadata).
    const metas = await groq<Metadata[]>('*[_type == $type && $id in translations[].value._ref]', {type: METADATA_TYPE, id: data.id}, 'published')
    const ids = [...new Set(metas.flatMap((m) => membersOf(m).map((x) => x.id)))]
    // A member deleted from outside (the API, another studio) leaves its entry behind: only
    // the ones that still exist, as a draft or published, are translations. In the same read,
    // the metadata a refused publish left as a draft (stranded: settled before a fenced retry).
    const metaDrafts = metas.map((m) => `drafts.${m._id}`)
    const asked = [...ids.flatMap((id) => [id, `drafts.${id}`]), ...metaDrafts]
    const found = asked.length ? await groq<{_id: string}[]>('*[_id in $ids]{_id}', {ids: asked}, 'raw') : []
    const members = found.filter((d) => !metaDrafts.includes(d._id))
    const stranded = metas.filter((m) => found.some((d) => d._id === `drafts.${m._id}`)).map((m) => m._id)
    return {metas, alive: [...new Set(members.map((d) => d._id.replace(/^drafts\./, '')))], stranded} as unknown as Json
  })

const readGroup = async (id: string) => (await fetchGroup({data: {id}})) as unknown as Group

/** The translation group of `id`, kept live by the menu (a metadata or member frame reads it again, lib/live.ts). */
export const groupQuery = (id: string) => queryOptions({queryKey: ['translations', id], staleTime: 10_000, queryFn: () => readGroup(id)})

const key = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12)
const TRIES = 4

/**
 * `id`'s group, read fresh and written through the studio's mutate (lib/edits.ts: the metadata's
 * publish goes reviewed, lib/kept-publish.ts). A settle publishes a stranded metadata draft the
 * same way: a bare publish of the kept type, reviewed as stored.
 */
const groupIo = (id: string): GroupIo<{results: {document: Doc}[]}> => ({
  read: () => readGroup(id),
  write: async (mutations) => (await mutate({data: {mutations}})) as {results: {document: Doc}[]},
  settle: (metaId) => mutate({data: {mutations: settleMutations(metaId)}}),
})

/**
 * Create the `language` translation of `source` and link it, or find the one another editor
 * made first. One transaction holds the new document and its link (fenced on the metadata's
 * revision), so a refused or failed write leaves neither. Two editors creating the same
 * language at once: one write lands, the other is refused, reads again and gets the first's
 * document (`created: false`). The metadata's reviewed publish follows that transaction
 * (lib/kept-publish.ts); refused, it leaves the link as the metadata's draft, and the retry
 * publishes that draft first (translation-group.ts settled) rather than fence against it.
 */
export async function createTranslation(qc: QueryClient, source: Doc, config: TranslationConfig, language: string, extra: Record<string, unknown> = {}): Promise<{id: string; created: boolean}> {
  const id = source._publishedId
  // What the editor sees is what is copied: unsent edits go first.
  flush(qc, id)
  await whenSaved(id)
  const now = qc.getQueryData<Doc>(['doc', id]) ?? source
  const from = languageOf(now, config)
  if (!from || !now._rev) throw new Error('Choose a language for this document first')
  const got = await linkTranslation(groupIo(id), {id, from, type: now._type, language, tries: TRIES, key, newId: () => crypto.randomUUID(), doc: (newId) => translationDoc(now, newId, now._type, config.languageField, language, extra)})
  if (!got.created) return got
  // The pane that opens on it draws at once; the server's frame replaces this.
  qc.setQueryData(['doc', got.id], {...got.result.results[0]!.document, _hasPublished: false})
  void qc.invalidateQueries({queryKey: ['translations']})
  void qc.invalidateQueries({queryKey: ['list', now._type]})
  return {id: got.id, created: true}
}

/**
 * Duplicate with translations (the plugin's action): a copy of `source` and of each linked
 * translation, as the editor sees them, linked as a new group in one transaction. Returns the
 * copy of `source`. Refused when the group has no other living member. As Duplicate: what an
 * original left empty stays empty (a null where Barkpark would fill an initial value).
 */
export async function duplicateWithTranslations(qc: QueryClient, source: Doc, initialValues?: Record<string, unknown>): Promise<string> {
  const id = source._publishedId
  const linked = Object.entries(translationsIn(await readGroup(id), id)).sort(([, a], [, b]) => Number(b === id) - Number(a === id))
  if (linked.length < 2 || linked[0]![1] !== id) throw new Error('Document has no other translations')
  // What the editor sees is what is copied: unsent edits go first.
  for (const [, x] of linked) flush(qc, x)
  await Promise.all(linked.map(([, x]) => whenSaved(x)))
  const docs = await Promise.all(linked.map(([, x]) => (x === id ? (qc.getQueryData<Doc>(['doc', id]) ?? source) : qc.fetchQuery(docQuery(source._type, x)))))
  const members = linked.flatMap(([language], i) => (docs[i] ? [{language, doc: withCopyNulls(initialValues, docs[i]!)}] : []))
  if (members.length < 2) throw new Error('Document has no other translations')
  const newIds = members.map(() => crypto.randomUUID())
  const r = (await mutate({data: {mutations: duplicateGroupMutations(members, newIds, source._type, members.map(() => key()))}})) as {results: {document: Doc}[]}
  // The pane that opens on the copy draws at once; the server's frame replaces this.
  newIds.forEach((x, i) => r.results[i]?.document && qc.setQueryData(['doc', x], {...r.results[i]!.document, _hasPublished: false}))
  void qc.invalidateQueries({queryKey: ['translations']})
  void qc.invalidateQueries({queryKey: ['list', source._type]})
  return newIds[0]!
}

/** Take `id` out of its translation group (its document stays). True when a link was removed. */
export async function unlinkTranslation(qc: QueryClient, id: string): Promise<boolean> {
  return unlink(qc, id, groupIo(id))
}

async function unlink(qc: QueryClient, id: string, io: GroupIo<unknown>) {
  try {
    return await unlinkEverywhere(io, id, TRIES)
  } finally {
    void qc.invalidateQueries({queryKey: ['translations']})
  }
}

/**
 * After a refused delete: take `id` out of the groups the refusal names, if it names nothing
 * else. Returns when the delete is worth asking again, throws `refusal` when it is not.
 */
async function leaveNamedGroups(qc: QueryClient, id: string, refusal: unknown) {
  const refs = refusedReferrers((refusal as Error).message)
  if (!refs?.every((r) => typeof r?.id === 'string' && r.id) || !onlyGroupLink(refs)) throw refusal
  const blockers = new Set(refs.map((r) => r.id.replace(/^drafts\./, '')))
  const io = groupIo(id)
  let wrote = false
  let outdated = false
  // Check the very read used for the write: before the first one, exactly the groups the
  // refusal names. After it, some or all of them may be gone (a stored unlink was published):
  // the document is out of those. A group the refusal did not name always stops it, but once
  // our write took it out of a named one the refusal is outdated: only a new one can tell.
  const read = async () => {
    const group = await readGroup(id).catch(() => null)
    if (!group || (!wrote && group.metas.length !== blockers.size)) throw refusal
    if (!group.metas.every((m) => blockers.has(m._id))) {
      outdated = wrote && [...blockers].some((b) => !group.metas.some((m) => m._id === b))
      throw refusal
    }
    return group
  }
  const write: typeof io.write = (mutations) => {
    wrote = true
    return io.write(mutations)
  }
  const left = await unlink(qc, id, {...io, read, write}).catch((err: unknown) => {
    if (outdated) return true
    throw err
  })
  // Nothing left to unlink after a write: another editor took it out. The delete is asked again.
  if (!left && !wrote) throw refusal
}

/**
 * Delete a document that may be a translation: the document, then its link. The link going
 * second loses nothing if it fails: an entry whose document is gone reads as "not translated
 * yet" and the next create replaces it. Where Barkpark does count the metadata's reference
 * (a dataset that declares the type), unlink first only if the refusal names just the
 * translation group. An ordinary reference would still block the second delete. That one
 * refused (another editor linked the document into a new group meanwhile), its refusal is
 * judged the same way, once: the third answer is the last.
 */
export async function deleteTranslated(qc: QueryClient, doc: Doc, translated: boolean) {
  if (!translated) return deleteDoc(qc, doc)
  try {
    await deleteDoc(qc, doc)
  } catch (err) {
    await leaveNamedGroups(qc, doc._publishedId, err)
    return deleteDoc(qc, doc).catch(async (again: unknown) => {
      await leaveNamedGroups(qc, doc._publishedId, again)
      return deleteDoc(qc, doc)
    })
  }
  await unlinkTranslation(qc, doc._publishedId).catch(() => false)
}
