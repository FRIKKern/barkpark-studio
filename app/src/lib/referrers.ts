import type {Backlink} from './data.ts'

// The documents that refer to one, as Sanity's delete dialog and Incoming references count
// them: a draft and its published version are one document, several fields from one
// document are one row, and a document that links to itself is not a referrer.
// Pure, so it is unit-tested here.

/** One row per referring document, under its published id, keeping the first field that refers; `selfId` is dropped. */
export function referrersOf(refs: readonly Backlink[], selfId: string): Backlink[] {
  const self = selfId.replace(/^drafts\./, '')
  const seen = new Set<string>()
  const out: Backlink[] = []
  for (const ref of refs) {
    const id = ref.from_doc_id.replace(/^drafts\./, '')
    if (id === self || seen.has(id)) continue
    seen.add(id)
    out.push({...ref, from_doc_id: id})
  }
  return out
}
