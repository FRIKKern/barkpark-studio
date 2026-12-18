import {createServerFn} from '@tanstack/react-start'
import {bpFetch, bpReview, dataset} from '../server/barkpark'
import {currentEditor} from '../server/auth'
import {sendKept} from './kept-publish'
import {sharedChange, sharedDoc, sharedFromDoc, type SharedChange, type SharedDoc, type SharedFields, type SharedQuery} from './vision-shared-doc'

// J37, Vision's shared queries, as Sanity keeps them: documents in the dataset that
// everyone in the workspace sees (Sanity: `vision.sharedQuery`), here of the hidden
// studio type `studioVisionQuery` (fixtures/barkpark-schema, kept out of the desk,
// lists and search like comments and tasks). Personal ones stay in prefs
// (lib/vision-queries.ts). Only the author renames, unshares or deletes one; the author
// is stamped here on the server from the signed-in editor, never sent by the page. Each
// keeps its params, as a personal one does (lib/vision-shared-doc.ts).

export const SHARED_TYPE = 'studioVisionQuery'

export type {SharedQuery}

type Json = string | number | boolean | null | Json[] | {[k: string]: Json}

/** A shared query is a kept type (I6014): its publish goes with Barkpark's review of it, confirmed here (lib/kept-publish.ts). */
async function write(mutations: Json[]) {
  const res = await sendKept(mutations, {
    send: (part) => bpFetch(`/v1/data/mutate/${dataset()}`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({mutations: part})}),
    review: bpReview,
  })
  if (!res.ok) throw new Error(`Could not save the shared query (${res.status})`)
}

const me = () => currentEditor()?.email ?? null

export const listSharedQueries = createServerFn({method: 'GET'}).handler(async (): Promise<SharedQuery[]> => {
  const res = await bpFetch(`/v1/data/query/${dataset()}/${SHARED_TYPE}?perspective=published&order=savedAt:desc&limit=200`)
  if (!res.ok) throw new Error(`Could not load the shared queries (${res.status})`)
  const docs = ((await res.json()) as {result: {documents: SharedDoc[]}}).result.documents
  const editor = me()
  return docs.map((d) => sharedFromDoc(d, editor))
})

export const shareQuery = createServerFn({method: 'POST'})
  .validator((d: SharedFields) => d)
  .handler(async ({data}) => {
    const id = `vq-${crypto.randomUUID()}`
    const doc = {...sharedDoc(data, id, me(), new Date().toISOString()), _type: SHARED_TYPE}
    await write([{create: doc}, {publish: {id, type: SHARED_TYPE}}])
    return {key: id}
  })

/** Only the author changes a shared query (Sanity's rule); the server checks. */
async function own(id: string) {
  const res = await bpFetch(`/v1/data/doc/${dataset()}/${SHARED_TYPE}/${encodeURIComponent(id)}?perspective=published`)
  if (!res.ok) throw new Error(`Shared query not found (${res.status})`)
  if ((((await res.json()) as {result: SharedDoc}).result.authorEmail ?? null) !== me()) throw new Error('Only the author can change a shared query.')
}

/** Rename, or Sanity's "Update" (the query being edited, saved now). Never the author. */
export const updateSharedQuery = createServerFn({method: 'POST'})
  .validator((d: {key: string; set: SharedChange}) => d)
  .handler(async ({data}) => {
    await own(data.key)
    const set = sharedChange(data.set)
    if (Object.keys(set).length === 0) return {ok: true}
    await write([{patch: {id: data.key, type: SHARED_TYPE, set}}, {publish: {id: data.key, type: SHARED_TYPE}}])
    return {ok: true}
  })

/** Unshare (it moves to the author's personal list, page side) or delete: the document goes. */
export const deleteSharedQuery = createServerFn({method: 'POST'})
  .validator((key: string) => key)
  .handler(async ({data}) => {
    await own(data)
    await write([{delete: {id: data, type: SHARED_TYPE, force: true}}])
    return {ok: true}
  })
