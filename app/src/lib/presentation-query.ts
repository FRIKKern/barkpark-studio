import {createServerFn} from '@tanstack/react-start'
import {dataset} from '../server/barkpark'
import {previewQuery} from '../server/presentation-query'
import {publishedId, type PreviewAnswer} from './presentation-comlink'
import type {MainDocumentGroq} from './presentation-routes'

type Ask = {dataset: string; perspective: string; query: string; params: Record<string, unknown>}

// The answer crosses as text: a GROQ result is any JSON.
const ask = createServerFn({method: 'POST'})
  .validator((d: Ask) => d)
  .handler(async ({data}) => JSON.stringify(await previewQuery(data)))

/** A preview page's live query, run on the server as the signed-in editor (server/presentation-query.ts). */
export const runPreviewQuery = async (data: Ask): Promise<PreviewAnswer> => JSON.parse(await ask({data})) as PreviewAnswer

// J61: a page's main document by its GROQ filter, through the same read (the editor's own token, drafts).
const findMain = createServerFn({method: 'POST'})
  .validator((d: MainDocumentGroq) => d)
  .handler(async ({data}): Promise<{_publishedId: string; _type: string} | null> => {
    const got = await previewQuery({dataset: dataset(), perspective: 'drafts', query: `*[(${data.filter})]{_id, _type}`, params: data.params})
    const doc = got.ok && Array.isArray(got.result) ? (got.result as {_id?: unknown; _type?: unknown}[]).find((d) => typeof d?._id === 'string' && typeof d._type === 'string') : undefined
    return doc ? {_publishedId: publishedId(doc._id as string), _type: doc._type as string} : null
  })

/** The first document a main-document filter matches (lib/presentation-routes.ts), or null. */
export const findMainDocument = (data: MainDocumentGroq) => findMain({data})
