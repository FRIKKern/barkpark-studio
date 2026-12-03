import type {Backlink} from './data'

/**
 * The documents that refer to one, each once (J17): a draft and its published version are
 * one document (the row links to the published id), several fields from one document are
 * one row (the first field kept), and the document itself is left out. Order is kept.
 * Sanity's delete dialog counts and lists documents, not links.
 */
export function referrersOf<T extends Backlink>(refs: readonly T[] | undefined, selfId: string): T[] {
  const self = selfId.replace(/^drafts\./, '')
  const seen = new Set<string>()
  const rows: T[] = []
  for (const r of refs ?? []) {
    const id = r.from_doc_id.replace(/^drafts\./, '')
    if (id === self || seen.has(id)) continue
    seen.add(id)
    rows.push({...r, from_doc_id: id})
  }
  return rows
}
