import type {QueryClient} from '@tanstack/react-query'
import {docQuery, docTitle, readServerDoc, refTypesOf, schemaOf, schemasQuery} from './data'
import {rulesFor} from './use-custom-rules'
import {fileInfoQuery} from './file-info'
import {slugsTakenAmong} from './slug-unique'
import studio from '../studio.config'
import type {CheckJudge, Judge} from './bulk-publish'
import type {T} from './i18n'

/**
 * What a publish asks of a draft (lib/publish-check.ts), with the pane's reads: the whole
 * draft read fresh (a list row may be a projection), each reference's target. Publish selected
 * reads through the cache (BulkBar), as the list does.
 */
export function bulkJudge(qc: QueryClient, t: T): Judge {
  const schemas = qc.getQueryData(schemasQuery.queryKey) ?? []
  return {
    conditions: studio.form?.conditions,
    schemaFor: (type) => schemaOf(schemas, type),
    rulesFor,
    nameOf: (d, s) => (s ? docTitle(d, s, t) : d._publishedId),
    t,
    widthOf: (ref) => qc.getQueryData(fileInfoQuery(ref).queryKey),
    readDoc: (type, id) => qc.fetchQuery({...docQuery(type, id, {fresh: true}), staleTime: 0}),
    readRef: (f, id) => qc.fetchQuery(docQuery(refTypesOf(f), id)),
    slugsAmong: (docs) => slugsTakenAmong(qc, docs, (type) => schemaOf(schemas, type)),
  }
}

/**
 * One document's check before its publish review is offered (I6014, bulk-publish.ts
 * checkedReview): the same rules, with the draft read fresh from Barkpark and kept out of
 * the open pane's cache, so the check sees exactly the revision Barkpark reviewed.
 */
export function documentJudge(qc: QueryClient, t: T): CheckJudge {
  const {nameOf: _n, slugsAmong: _s, ...judge} = bulkJudge(qc, t)
  return {...judge, readDoc: (type, id) => readServerDoc(type, id, {fresh: true})}
}
