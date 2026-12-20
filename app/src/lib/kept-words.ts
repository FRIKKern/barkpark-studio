import type {Block, BlockOp, Rev} from './blocks'

// D21, after Barkdown's retained drafts ("Put the words back", tabs/paper.js): when a
// canvas save fails, what the author wrote is kept on this computer at once, not at
// quit, so a closed tab or a crash loses nothing. On reopen the document offers it back.
// Entries are scoped by document, field, workspace and editor (another editor in
// this browser is never offered them, task-78bb96e068c0550a); a new paper conflict retains the prior offer.

export type Kept = {at: number; rev: Rev; paperId?: string; blocks: Block[]; id?: string; previous?: Kept}

// Keep inline runs together and separate blocks and list items for copying.
// Only render text, never a retained block's markup or interactive controls.
export function keptText(blocks: Block[]): string {
  const words = (part: unknown, separator = ''): string => {
    if (typeof part === 'string') return part
    if (Array.isArray(part)) return part.map((item) => words(item)).join(separator)
    if (!part || typeof part !== 'object') return ''
    const b = part as Record<string, unknown>
    const rows = Array.isArray(b.rows) ? b.rows.map((row) => words(row, '\t')) : []
    const body = b.text ?? b.content ?? b.value ?? b.children
    const lines = [b.title, body, b.label, b.alt, b.caption, words(b.items, '\n'), words(b.head, '\t'), ...rows]
    return lines.map((line) => words(line)).filter(Boolean).join('\n')
  }
  return words(blocks, '\n')
}

const KEY = 'bp-kept-words:'
export const keptKey = (scope: string, editor: string | null, type: string, id: string, field?: string) => `${KEY}${scope}|${editor ?? '-'}|${type}|${id}${field ? `|${field}` : ''}`

// Versioned snapshots are immutable. A different tab can add another between
// compare and remove without either operation touching the other's key.
// Keep the usual prefix and suffix for sign-out, keptFor and keptAt.
const SNAPSHOT = KEY + 'paper:' // retain the original paper snapshot namespace
const entryKey = (key: string, draft: Kept) => draft.id ? SNAPSHOT + draft.id + ':' + key : key

export function keep(key: string, kept: Kept) {
  try {
    localStorage.setItem(entryKey(key, kept), JSON.stringify(kept))
    return true
  } catch {
    return false // private mode or full: the card still says the edit is on screen only
  }
}

function readEntry(key: string): Kept | null {
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? 'null') as Kept | null
    return kept && Array.isArray(kept.blocks) ? kept : null
  } catch {
    return null
  }
}

export function readKept(key: string): Kept | null {
  let latest = readEntry(key) // documents and legacy paper drafts
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k?.startsWith(SNAPSHOT) || k.slice(k.indexOf(':', SNAPSHOT.length) + 1) !== key) continue
      const draft = readEntry(k)
      if (draft && (!latest || draft.at > latest.at)) latest = draft
    }
  } catch {}
  return latest
}

export function sameOffer(current: Kept | null, offered: Kept) {
  return offered.id ? current?.id === offered.id : JSON.stringify(current) === JSON.stringify(offered)
}

export function finishKept(key: string, offered: Kept) {
  // A newer draft may already be on top. Only compare and retire the
  // exact entry that was restored or explicitly discarded.
  const entry = entryKey(key, offered)
  if (!sameOffer(readEntry(entry), offered)) return
  // Before separate storage keys, a prior offer was embedded in the entry.
  if (!offered.id && offered.previous) keep(key, offered.previous)
  else forget(entry)
}

/** Whether this browser keeps words for a doc's canvas (any scope or editor: the canvas checks its own). */
export function keptFor(type: string, id: string, field?: string) {
  const end = `|${type}|${id}${field ? `|${field}` : ''}`
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(KEY) && k.endsWith(end)) return true
    }
  } catch {}
  return false
}

/** When this browser last kept words for any canvas of a doc (null: none). */
export function keptAt(type: string, id: string) {
  let at: number | null = null
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k?.startsWith(KEY) || !(k.endsWith(`|${type}|${id}`) || k.includes(`|${type}|${id}|`))) continue
      const kept = readEntry(k)
      if (kept && (at === null || kept.at > at)) at = kept.at
    }
  } catch {}
  return at
}

export function forget(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {}
}

const free = (b: Block) => typeof b.fieldName !== 'string' && b.role !== 'title'
const same = (a: Block, b: Block) => JSON.stringify(a) === JSON.stringify(b)

// Put back can only replace titles and bound fields in place. A missing
// target leaves no operation for those words, even when other blocks differ.
export function missingKeptTarget(server: Block[], kept: Block[]) {
  const ids = new Set(server.map((b) => b.id))
  return kept.some((b) => !free(b) && !ids.has(b.id))
}

/**
 * The one write that puts the kept words back over the document as it is now (the
 * replaced text stays in its history): bound and title blocks are replaced in place,
 * the free blocks are swapped for the kept ones in their order, as Barkdown does.
 * Empty when the document already says what was kept.
 */
export function putBackOps(server: Block[], kept: Block[]): BlockOp[] {
  const byId = new Map(server.map((b) => [b.id, b]))
  const bound = kept.filter((b) => !free(b) && byId.has(b.id) && !same(byId.get(b.id)!, b)).map((b) => ({op: 'replace-block', id: b.id, block: b}))
  const keptFree = kept.filter(free)
  const serverFree = server.filter(free)
  if (keptFree.length === serverFree.length && keptFree.every((b, i) => same(b, serverFree[i]!))) return bound
  const stamp = Date.now().toString(36)
  return [
    ...bound,
    ...serverFree.map((b) => ({op: 'remove-block', id: b.id})),
    ...keptFree.map((b, i) => ({op: 'append-block', block: {...b, id: `kept-${stamp}-${i}`}})),
  ]
}

/**
 * D22: the ops that take a document back to `before` (Barkdown's restoreBlocks): an
 * append is undone by removing what was added; anything else as putBackOps.
 */
export function restoreOps(current: Block[], before: Block[]): BlockOp[] {
  if (before.length <= current.length && before.every((b, i) => same(b, current[i]!))) return current.slice(before.length).reverse().map((b) => ({op: 'remove-block', id: b.id}))
  return putBackOps(current, before)
}
