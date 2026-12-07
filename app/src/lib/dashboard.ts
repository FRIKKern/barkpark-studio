import type {ComponentType} from 'react'
import type {Doc} from './data'
import type {Task} from './tasks'
import type {Schedule} from './schedule-read'

// The Dashboard tool (Sanity's @sanity/dashboard): what a studio config may say, and what
// each widget shows of what it read. Pure, so node's tests load it (dashboard.test.ts); the
// reads are lib/dashboard-data.ts, the page components/Dashboard.tsx.

/** Sanity's layout widths: one column, two, three, or the whole row. */
export type Width = 'small' | 'medium' | 'large' | 'full'
export type WidgetLayout = {width?: Width}

export const BUILT_IN = ['drafts', 'recent', 'tasks', 'scheduled', 'members', 'projectInfo'] as const
export type BuiltIn = (typeof BUILT_IN)[number]
/** One of the studio's own widgets, by name. */
export type BuiltInWidget = {type: BuiltIn; title?: string; limit?: number; layout?: WidgetLayout}
/**
 * Sanity's document list widget (sanity-plugin-dashboard-widget-document-list): its options,
 * `order` as GROQ's (`_createdAt desc`). `query` (with its `$params`): the rows are what it
 * reads, in its order, instead of the list's own `*[_type in $types]`.
 */
export type DocumentListWidget = {type: 'documentList'; title?: string; types?: string[]; order?: string; limit?: number; query?: string; params?: Record<string, unknown>; createNew?: boolean; createButtonText?: string; layout?: WidgetLayout}
/** A widget of the studio's own making: Sanity's `{name, component, layout}`; `title` is its header. */
export type CustomWidget = {name: string; title?: string; component: ComponentType; layout?: WidgetLayout}
export type WidgetConfig = BuiltInWidget | DocumentListWidget | CustomWidget
export type DashboardConfig = {widgets?: WidgetConfig[]}

type ResolvedBuiltIn = {[K in BuiltIn]: {kind: K; title: string; limit: number}}[BuiltIn]
export type Resolved = {key: string; width: Width} & (
  | ResolvedBuiltIn
  | {kind: 'documentList'; title: string; types: string[] | null; order: string; limit: number; query?: string; params?: Record<string, unknown>; createNew: boolean; createButtonText?: string}
  | {kind: 'custom'; title?: string; component: ComponentType}
)

/** With no `widgets` in the config: what an editor opens the studio for. */
export const DEFAULT_WIDGETS: WidgetConfig[] = [{type: 'drafts'}, {type: 'recent'}, {type: 'tasks'}, {type: 'scheduled'}, {type: 'members'}]

const TITLES: Record<BuiltIn, string> = {drafts: 'Unpublished changes', recent: 'Recently edited', tasks: 'My tasks', scheduled: 'Scheduled', members: 'Members', projectInfo: 'Project info'}
const WIDTHS: Record<BuiltIn | 'documentList' | 'custom', Width> = {drafts: 'medium', recent: 'medium', tasks: 'small', scheduled: 'small', members: 'small', projectInfo: 'small', documentList: 'medium', custom: 'small'}
const LIMITS: Record<BuiltIn, number> = {drafts: 6, recent: 6, tasks: 6, scheduled: 5, members: 8, projectInfo: 1}
export const LIMIT_MAX = 25

const widthOf = (layout: unknown, kind: keyof typeof WIDTHS): Width => {
  const w = (layout as WidgetLayout | undefined)?.width
  return w === 'small' || w === 'medium' || w === 'large' || w === 'full' ? w : WIDTHS[kind]
}
const limitOf = (limit: unknown, otherwise: number) => (typeof limit === 'number' && Number.isFinite(limit) ? Math.max(1, Math.min(LIMIT_MAX, Math.floor(limit))) : otherwise)
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

/** A list's `params` as they travel to the server: a plain object of JSON values, else none. */
function paramsOf(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  try {
    return JSON.parse(JSON.stringify(v)) as Record<string, unknown>
  } catch {
    return {}
  }
}
/** A short stable name for a string (a list's query and params, in its key). */
const hashOf = (s: string) => {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

const ORDER_PART = /^([A-Za-z_][\w.]*)(?:[\s:]+(asc|desc))?$/i
/** A list's order as GROQ takes it (`_updatedAt desc, title asc`), from Sanity's spelling or Barkpark's (`_updatedAt:desc`); anything else is Sanity's default, last created. */
export function orderExpr(order: unknown): string {
  const parts = typeof order === 'string' ? order.split(',').map((p) => ORDER_PART.exec(p.trim())) : []
  if (!parts.length || parts.some((m) => !m)) return '_createdAt desc'
  return parts.map((m) => `${m![1]} ${(m![2] ?? 'asc').toLowerCase()}`).join(', ')
}

/**
 * The config's widgets as the page draws them: defaults filled in, limits within 1–25, an
 * entry the studio cannot draw (an unknown type, a custom one without a component) left
 * out, and a key each (two lists of posts are two widgets).
 */
export function resolveWidgets(config: DashboardConfig | undefined): Resolved[] {
  const widgets = Array.isArray(config?.widgets) ? config.widgets : DEFAULT_WIDGETS
  const seen = new Map<string, number>()
  const keyed = (base: string) => {
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return n ? `${base}-${n + 1}` : base
  }
  return widgets.flatMap((w): Resolved[] => {
    if (!w || typeof w !== 'object') return []
    if ('component' in w) {
      const name = text(w.name)
      return name && typeof w.component === 'function' ? [{kind: 'custom', key: keyed(`custom-${name}`), title: text(w.title), component: w.component, width: widthOf(w.layout, 'custom')}] : []
    }
    if (w.type === 'documentList') {
      const types = Array.isArray(w.types) ? w.types.filter((x): x is string => typeof x === 'string' && !!x) : null
      const order = orderExpr(w.order)
      const query = text(w.query)
      const params = query ? paramsOf(w.params) : undefined
      return [
        {
          kind: 'documentList',
          // A list of its own query is named by it and its params: the same query for another $param is another list.
          key: keyed(query ? `list-query-${hashOf(`${query}\n${JSON.stringify(params)}`)}` : `list-${types?.join('+') || 'all'}`),
          // Sanity's default title is for its default order.
          title: text(w.title) ?? (order === '_updatedAt desc' ? 'Last edited' : 'Last created'),
          types: types?.length ? types : null,
          order,
          limit: limitOf(w.limit, 10),
          ...(query ? {query, params} : {}),
          // Sanity's: on unless turned off, and only a list of one type has a button.
          createNew: w.createNew !== false && types?.length === 1,
          createButtonText: text(w.createButtonText),
          width: widthOf(w.layout, 'documentList'),
        },
      ]
    }
    if (!BUILT_IN.includes(w.type)) return []
    return [{kind: w.type, key: keyed(w.type), title: text(w.title) ?? TITLES[w.type], limit: limitOf(w.limit, LIMITS[w.type]), width: widthOf(w.layout, w.type)}]
  })
}

/**
 * The Dashboard tool is on when the studio config has a `dashboard`, and a deployment that
 * names its tools (VITE_STUDIO_TOOLS → `navbarTools`) names `dashboard` among them. Off, it
 * has no navbar entry and `/dashboard` is not found.
 */
export const dashboardEnabled = (config: {dashboard?: DashboardConfig; navbarTools?: string[]}) => !!config.dashboard && (!config.navbarTools || config.navbarTools.includes('dashboard'))

// --- Document rows -------------------------------------------------------------------------

/** A document as Barkpark's GROQ read gives it (the raw perspective): a draft's id starts `drafts.`. */
export type RawDoc = {_id: string; _type: string; _updatedAt: string} & Record<string, unknown>
const publishedId = (id: string) => id.replace(/^drafts\./, '')

/** A published version's times, by id: when it last changed, and when the document was created. */
export type PublishedTimes = Record<string, {_updatedAt: string; _createdAt?: string}>

/**
 * Rows from a raw read, in its order: one per document, the draft in front of its published
 * version (as lists show it), each marked as lists mark theirs (`_draft`, `_publishedId`,
 * `_hasPublished`, `_publishedAt`). `published`: the published versions of the drafts, by id
 * (the second read); a published version in `raw` itself counts too.
 *
 * A draft of a published document is a row of its own in Barkpark, created when the editing
 * began: its `_createdAt` is that moment, not the document's. A row says the document's, and
 * a list of the last created (`order`) is put in that order here, or every document someone
 * starts editing would be its newest. `window`: how many rows the read asked for.
 */
export function docRows(raw: RawDoc[], published: PublishedTimes, limit: number, order?: string, window = Infinity): Doc[] {
  const live = new Map(Object.entries(published))
  for (const d of raw) if (!d._id.startsWith('drafts.')) live.set(d._id, {_updatedAt: d._updatedAt, _createdAt: typeof d._createdAt === 'string' ? d._createdAt : undefined})
  const rows = new Map<string, Doc>()
  for (const d of raw) {
    const id = publishedId(d._id)
    const draft = d._id !== id
    const had = rows.get(id)
    if (had && (had._draft || !draft)) continue
    const pub = live.get(id)
    // A draft met after its published version takes the row where that one stood.
    rows.set(id, {...d, _rev: String(d._rev ?? ''), _publishedId: id, _draft: draft, _hasPublished: !draft || !!pub, _publishedAt: pub?._updatedAt, ...(draft && pub?._createdAt ? {_createdAt: pub._createdAt} : {})} as Doc)
  }
  const all = [...rows.values()]
  if (order !== '_createdAt desc') return all.slice(0, limit)
  all.sort((a, b) => String(b._createdAt ?? '').localeCompare(String(a._createdAt ?? '')))
  // A full read (`window` rows) ends somewhere: every document created after its last row's
  // time is in it (as itself, or as a draft that began later still), one created before may
  // not be. With many drafts open on old documents the newest ones fall outside, and an old
  // document would take their row: the list stops at that time instead. Shorter, never wrong.
  const edge = raw.length >= window ? String(raw.at(-1)!._createdAt ?? '') : ''
  return all.filter((d) => String(d._createdAt ?? '') >= edge).slice(0, limit)
}

/** The ids of the drafts among `raw` whose published version it does not hold: what the second read asks for. */
export const draftsToCheck = (raw: RawDoc[]): string[] => {
  const held = new Set(raw.filter((d) => !d._id.startsWith('drafts.')).map((d) => d._id))
  return [...new Set(raw.filter((d) => d._id.startsWith('drafts.')).map((d) => publishedId(d._id)))].filter((id) => !held.has(id))
}

export type RowsKind = {only: 'drafts' | 'all'; types: string[] | null; order: string; limit: number; query?: string; params?: Record<string, unknown>}

/**
 * The documents among what a list's own query read: its rows in its order, of the desk's
 * `types` only (never the studio's records, nor a projection without `_id` and `_type`).
 */
export const queryDocs = (result: unknown, types: string[]): RawDoc[] =>
  (Array.isArray(result) ? result : []).filter((d): d is RawDoc => !!d && typeof d === 'object' && typeof (d as RawDoc)._id === 'string' && typeof (d as RawDoc)._type === 'string' && types.includes((d as RawDoc)._type))

/**
 * A live frame's document (as editors now see it) put into a widget's rows without a read:
 * the new rows, the same rows when the frame is not this widget's, or null when only a read
 * can tell (a list in an order of its own, a row gone from a full list, a draft whose
 * published version is unknown). Typing in a document is frames by the dozen: none may cost
 * a read.
 */
export function withFrame(rows: Doc[], doc: Doc, kind: RowsKind): Doc[] | null {
  if (kind.types && !kind.types.includes(doc._type)) return rows
  // A list of its own query: only the query can tell whether the document is among its rows
  // now. The page asks one read once frames go quiet (quietRead), never one per frame.
  if (kind.query) return null
  const at = rows.findIndex((r) => r._publishedId === doc._publishedId)
  const was = at < 0 ? undefined : rows[at]
  if (was && was._updatedAt > doc._updatedAt) return rows
  if (kind.only === 'drafts' && !doc._draft) {
    // Published (or the draft is gone): no longer an unpublished change. A full list has more to show.
    if (!was) return rows
    return rows.length >= kind.limit ? null : rows.filter((r) => r !== was)
  }
  // Last created: a published document older than every row of a full list changes nothing here.
  // (A draft's own `_createdAt` is when its editing began, docRows: it cannot tell.)
  const last = rows.at(-1)?._createdAt
  if (!was && !doc._draft && kind.order === '_createdAt desc' && rows.length >= kind.limit && typeof last === 'string' && typeof doc._createdAt === 'string' && doc._createdAt <= last) return rows
  const hasPublished = !doc._draft || (doc._hasPublished ?? was?._hasPublished)
  if (hasPublished === undefined) return null
  const row = {...doc, _hasPublished: hasPublished, _publishedAt: doc._draft ? (doc._publishedAt ?? was?._publishedAt) : doc._updatedAt} as Doc
  if (kind.order === '_updatedAt desc') return [row, ...rows.filter((r) => r !== was)].slice(0, kind.limit)
  // Another order: a row in the list is redrawn where it stands when its order cannot have
  // changed (last created); anything else is read again.
  if (was && kind.order === '_createdAt desc') return rows.map((r) => (r === was ? ({...row, _createdAt: was._createdAt} as Doc) : r))
  return null
}

/** A frame as the rows take it: the document as editors now see it, or null when it was deleted or its draft discarded. */
export type RowFrame = {id: string; doc: Doc | null}
export const applyRowFrame = (rows: Doc[], f: RowFrame, kind: RowsKind): Doc[] | null => (f.doc ? withFrame(rows, f.doc, kind) : withoutFrame(rows, f.id))

/**
 * A read's answer, with the frames heard while it was out put back onto it. The read was
 * answered at some moment after it began; a frame heard since may be newer than the answer,
 * and the answer alone would put the document back as it was (a draft missing from
 * Unpublished changes, a title from before the last edit, and nothing to put it right). A
 * frame the answer already holds changes nothing (withFrame keeps the newer row).
 *
 * Never a read per frame: `unplaced` are the frames the answer cannot take (a document it
 * does not hold and the frame cannot place), for which the caller asks ONE read once frames
 * have gone quiet (quietRead).
 */
export function replayFrames(answer: Doc[], frames: RowFrame[], kind: RowsKind): {rows: Doc[]; unplaced: RowFrame[]} {
  let rows = answer
  const unplaced: RowFrame[] = []
  for (const f of frames) {
    const next = applyRowFrame(rows, f, kind)
    if (next === null) unplaced.push(f)
    else rows = next
  }
  return {rows, unplaced}
}

export const QUIET_MS = 1500
export const CEILING_MS = 5000
/**
 * When the one read a widget was asked for goes out: once no frame has asked for QUIET_MS
 * (an editor saves about every second while typing: a read per save is what this is for),
 * and CEILING_MS after the first asked at the latest. `pending`: the read already waiting.
 */
export function quietRead(pending: {first: number} | undefined, now: number): {first: number; at: number} {
  const first = pending?.first ?? now
  return {first, at: Math.min(now + QUIET_MS, first + CEILING_MS)}
}

/**
 * What a task frame is to My tasks. A task is always published: a frame of its published
 * row is the task as it reads (`set`), its deletion the task gone (`remove`). A frame of its
 * draft that removes the draft (a discard) leaves the published task as it was, which the
 * frame does not carry: `read`.
 */
export function taskFrameKind(documentId: string, mutation: string, hasResult: boolean): 'set' | 'remove' | 'read' {
  const draft = documentId.startsWith('drafts.')
  if (mutation === 'discardDraft' || (draft && (mutation === 'delete' || !hasResult))) return 'read'
  return mutation === 'delete' || !hasResult ? 'remove' : 'set'
}

/**
 * A task frame put into the tasks the widget holds, with no read: the task as it now reads
 * (`task` null: deleted) in its place, a new one first, as the list is read (newest first).
 */
export function withTaskFrame(tasks: Task[], id: string, task: (Omit<Task, '_id'> & {_id?: string}) | null): Task[] {
  const at = tasks.findIndex((x) => x._id === id)
  if (!task) return at < 0 ? tasks : tasks.filter((x) => x._id !== id)
  const now = {...task, _id: id} as Task
  return at < 0 ? [now, ...tasks] : tasks.map((x, i) => (i === at ? now : x))
}

/** A document deleted, or a draft discarded: the rows as they are when it is not among them, else null (read again). */
export const withoutFrame = (rows: Doc[], id: string): Doc[] | null => (rows.some((r) => r._publishedId === publishedId(id)) ? null : rows)

// --- Tasks, schedules, members -------------------------------------------------------------

/**
 * The open tasks assigned to `me`, the soonest deadline first, then the newest. With no `me`
 * (shared sign-in: everyone works as one identity) every open task. A task still being
 * written (`state: 'draft'`) or done is never one.
 */
export function openTasks(tasks: Task[], me: string | null | undefined, limit: number): {rows: Task[]; total: number} {
  const mine = tasks
    .filter((x) => (x.state as string) === 'open' && (!me || x.assignee === me))
    .sort((a, b) => (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999') || b.createdAt.localeCompare(a.createdAt))
  return {rows: mine.slice(0, limit), total: mine.length}
}

/** A task's deadline against today (`yyyy-mm-dd`, the editor's own day). */
export const dueState = (dueAt: string | null | undefined, today: string): 'none' | 'overdue' | 'today' | 'later' => (!dueAt ? 'none' : dueAt < today ? 'overdue' : dueAt === today ? 'today' : 'later')

/** The editor's own day, `yyyy-mm-dd`, for dueState (a deadline is a date, not a moment). */
export const localDay = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

/**
 * A task row's deadline flag in the Tasks sidebar (Sanity's due badge, critical once passed):
 * overdue or due today, else none. A done task is never flagged, however late.
 */
export const dueFlag = (task: Pick<Task, 'dueAt' | 'state'>, today: string): 'overdue' | 'today' | undefined => {
  if (task.state === 'done') return undefined
  const due = dueState(task.dueAt, today)
  return due === 'overdue' || due === 'today' ? due : undefined
}

/** The schedules still to run, the soonest first. */
export function upcoming(schedules: Schedule[], limit: number): {rows: Schedule[]; total: number} {
  const pending = schedules.filter((s) => s.status === 'scheduled').sort((a, b) => a.publishAt.localeCompare(b.publishAt))
  return {rows: pending.slice(0, limit), total: pending.length}
}

export type MemberRow = {email: string; name: string; online: boolean; you: boolean}
/**
 * The workspace's people: who is online first (their presence in the studio right now, and
 * you), then by name. `online`: the presence names in the room (lower-cased emails).
 */
export function memberRows(people: string[], names: Record<string, string>, online: Iterable<string>, me: string | null | undefined, limit: number): {rows: MemberRow[]; total: number; onlineCount: number} {
  const here = new Set([...online].map((n) => n.trim().toLowerCase()))
  const self = me?.trim().toLowerCase()
  const all = people.map((email) => {
    const key = email.trim().toLowerCase()
    return {email, name: names[email]?.trim() || email.replace(/@.*/, ''), online: here.has(key) || key === self, you: key === self}
  })
  all.sort((a, b) => Number(b.you) - Number(a.you) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
  return {rows: all.slice(0, limit), total: all.length, onlineCount: all.filter((m) => m.online).length}
}

/** The members read was refused for this token (a read-only studio token cannot list members): the pickers' empty state, not an error. */
export const membersRefused = (error: unknown) => /\((401|403)\)/.test(error instanceof Error ? error.message : String(error ?? ''))

/** The roster's retries (lib/people.ts): React Query's three, but a refusal is final, so it never shows "Trying to connect…". */
export const rosterRetry = (failures: number, error: unknown) => !membersRefused(error) && failures < 3
