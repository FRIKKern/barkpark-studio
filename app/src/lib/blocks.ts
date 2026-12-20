import {queryOptions} from '@tanstack/react-query'
import {askCanvasFiles, type Files} from './canvas-files'
import {createServerFn} from '@tanstack/react-start'
import {bpFetch, dataset, underPressure} from '../server/barkpark'

// A document's PortableDoc block list, for the Freeform canvas (decision 0004).
// Reads take `?perspective=drafts` (the draft when there is one: `raw` answers the
// published row by its exact id, so a Classic edit's draft was missing); a canvas
// batch is one atomic write (applyBlockOps).

export type Block = {id: string; type: string} & Record<string, unknown>
export type BlockOp = {op: string} & Record<string, unknown>
type Json = string | number | boolean | null | Json[] | {[k: string]: Json}

const docPath = (type: string, id: string) => `/v1/data/doc/${dataset()}/${encodeURIComponent(type)}/${encodeURIComponent(id)}`

// `field`: a richText field's own block list (J10: `doc[field].blocks`) instead of the doc's.
const fetchBlocks = createServerFn({method: 'GET'})
  .validator((d: {type: string; id: string; field?: string; withDoc?: boolean; receiptRev?: Rev}) => d)
  .handler(async ({data}) => {
    const paper = data.type === 'paper' && !data.field
    const readDoc = async () => {
      const res = await bpFetch(`${docPath(data.type, data.id)}?perspective=drafts`, {}, undefined, {fresh: paper || data.withDoc})
      if (!res.ok) throw new Error(`Barkpark ${res.status} reading ${data.id}`)
      return ((await res.json()) as {result: {_rev: string; _updatedAt?: string; blocks?: Json[]; rev?: number} & Record<string, Json>}).result
    }
    let doc = await readDoc()
    let bpmlView: string | null | undefined
    // A successful save already supplied proof for its own rev. The canvas
    // still needs the JSON echo, which may have advanced in the meantime.
    if (paper && data.receiptRev !== (doc.rev ?? 0)) {
      // Only the paper's own integer rev binds the two reads. A shared bpFetch
      // drops custom headers. Read both afresh once more if a write split them.
      const path = `/v1/papers/${encodeURIComponent(data.id)}/source?format=bpml&dataset=${encodeURIComponent(dataset())}&perspective=drafts`
      for (let attempt = 0; ; attempt++) {
        const source = await bpFetch(path, {}, undefined, {fresh: true})
        await source.body?.cancel()
        // Empty or unprintable papers have no BPML view. Keep them readable
        // and allow only additions and moves until a view exists.
        if (source.status === 422) {
          bpmlView = null
          break
        }
        const view = source.headers.get('x-bpml-view')
        if (!source.ok || !view) throw new Error(`Barkpark ${source.status} reading BPML view for ${data.id}`)
        if (source.headers.get('x-paper-rev') === String(doc.rev ?? 0)) {
          bpmlView = view
          break
        }
        if (attempt === 1 || !source.headers.has('x-paper-rev')) throw new Error(`BPML revision mismatch reading ${data.id}`)
        doc = await readDoc()
      }
    }
    const blocks = data.field ? ((doc[data.field] as {blocks?: Json[]} | null)?.blocks ?? []) : (doc.blocks ?? [])
    // `docRev`: the document's `_rev` either way, what its history rows name (D22).
    return {rev: paper ? (doc.rev ?? 0) : doc._rev, ...(bpmlView !== undefined && {bpmlView}), docRev: doc._rev, updatedAt: doc._updatedAt ?? null, blocks, ...(data.withDoc && {doc})} as Json
  })

/** `rev`: the doc's `_rev`, or a paper's integer rev (what its ops fence on). */
export type Rev = string | number
/** A null view means Core explicitly refused BPML. An absent view on a save needs a fresh read. */
export type BlockVersion = {rev: Rev; bpmlView?: string | null}
export type Blocks = BlockVersion & {docRev?: string; updatedAt?: string | null; blocks: Block[]; doc?: Record<string, unknown>}
export const blocksQuery = (type: string, id: string, field?: string) =>
  queryOptions({queryKey: ['blocks', id, field ?? ''], staleTime: 0, queryFn: async () => (await fetchBlocks({data: {type, id, field}})) as unknown as Blocks})
export const readBlocks = async (type: string, id: string, field?: string, withDoc?: boolean, receipt?: BlockVersion) => {
  const receiptRev = type === 'paper' && !field && receipt?.bpmlView ? receipt.rev : undefined
  const read = (await fetchBlocks({data: {type, id, field, withDoc, receiptRev}})) as unknown as Blocks
  return receipt && receiptRev === read.rev ? {...read, bpmlView: receipt.bpmlView} : read
}

/**
 * Apply a canvas batch as ONE atomic write (Barkpark #21895 / #21900): all ops land
 * or none, fenced on `ifRev`; `rev` is the doc's rev after it. A field's own list
 * goes to /fields/:field/ops, the doc's to /ops.
 */
export type OpsResult<Message = string> = ({ok: true; rev: Rev; bpmlView?: string | null} | {ok: false; status: number; code?: string; message: Message; rev: Rev; actual?: Rev}) & {throttled?: boolean}
export const applyBlockOps = createServerFn({method: 'POST'})
  .validator((d: {type: string; id: string; field?: string; ops: Json[]; ifRev: Rev; bpmlView?: string | null; strictRev?: boolean}) => d)
  .handler(async ({data}) => {
    // A Bulldocs paper's own list goes to its member-token route (Barkpark #22149): the
    // document route refuses papers. Never mint proof here for an unseen view.
    const paper = data.type === 'paper' && !data.field
    if (paper && !data.bpmlView) {
      const intact = data.bpmlView === null && data.ops.every((op) =>
        op && typeof op === 'object' && 'op' in op && (op.op === 'append-block' || op.op === 'insert-after' || op.op === 'move-block'),
      )
      if (!intact) return {ok: false, status: 412, code: 'precondition_failed', message: 'Missing BPML view', rev: data.ifRev} as Json
    }
    const path = data.field
      ? `${docPath(data.type, data.id)}/fields/${encodeURIComponent(data.field)}/ops`
      : paper
        ? `/v1/papers/${encodeURIComponent(data.id)}/ops?dataset=${encodeURIComponent(dataset())}`
        : `${docPath(data.type, data.id)}/ops`
    const res = await bpFetch(path, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      // A field's batch is fenced on the blocks it names, not the whole doc (Barkpark
      // #23350): another editor's paragraph or field no longer refuses it. When studio
      // object conditions were checked, the whole revision must still be the one judged.
      body: JSON.stringify({ops: data.ops, ifRev: data.ifRev, ...(paper && {bpmlView: data.bpmlView}), ...(data.field && !data.strictRev ? {fence: 'blocks'} : {})}),
    })
    const body = (await res.json().catch(() => ({}))) as {result?: {rev: string}; rev?: number; bpmlView?: string | null; error?: {code?: string; message?: string; details?: {actual?: Rev}}}
    const throttled = underPressure()
    if (!res.ok) return {ok: false, status: res.status, code: body.error?.code, message: body.error?.message ?? `Barkpark ${res.status}`, rev: data.ifRev, actual: body.error?.details?.actual, throttled} as Json
    // The document route answers {result: {rev}}, the paper route its receipt {rev, …}.
    return {ok: true, rev: (body.result?.rev ?? body.rev)!, ...(paper && body.bpmlView && {bpmlView: body.bpmlView}), throttled} as Json
  })

/** The canvas's files on the connected Barkpark, which serves them (no token needed). */
export type CanvasFiles = {origin: string; script: string; styles: string[]}
let asked: {at: number; files: Files} | undefined
/** Where the canvas loads from (lib/canvas-files.ts), asked at most once a minute per server. */
export const canvasFiles = createServerFn({method: 'GET'}).handler(async (): Promise<CanvasFiles> => {
  const origin = process.env.BARKPARK_URL ?? ''
  if (!asked || Date.now() - asked.at > 60_000) {
    asked = {at: Date.now(), files: await askCanvasFiles(origin)}
  }
  return {origin, ...asked.files}
})
