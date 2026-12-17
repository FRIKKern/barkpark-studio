// J40: what Barkpark's schedules list says, read without the server (schedule-read.test.ts).

import type {FetchQueryOptions, QueryClient} from '@tanstack/react-query'

export type Schedule = {_id: string; documentId: string; type: string; publishAt: string; status: string; reason?: string | null}
export type ScheduleState = {supported: boolean; schedule: Schedule | null}
export type ScheduleLook = {label: string; tone: 'default' | 'critical'; reason: string | null}

/** What a failed schedule says when Barkpark gave no reason (Sanity: "could not be published"). */
export const FAILED_FALLBACK = 'Could not be published at the scheduled time'

const LABEL: Record<string, string> = {scheduled: 'Scheduled', paused: 'Paused', completed: 'Published', published: 'Published', cancelled: 'Deleted', failed: 'Failed'}

/**
 * A Releases row's state: its label, its tone, and for a failed publish the reason
 * Barkpark kept (`plain` reads a JSON error as words: edits.ts reasonOf), else the
 * fallback. As in Sanity, a failed scheduled draft is critical. Labels are English keys.
 */
export function scheduleState(schedule: Schedule, plain: (msg: string) => string | undefined = () => undefined): ScheduleLook {
  const label = LABEL[schedule.status] ?? schedule.status
  if (schedule.status !== 'failed') return {label, tone: 'default', reason: null}
  const raw = schedule.reason?.trim()
  const said = raw ? plain(raw) || raw : ''
  return {label, tone: 'critical', reason: said ? said[0]!.toUpperCase() + said.slice(1) : FAILED_FALLBACK}
}

/**
 * The doc's schedule as a query left it: null without one, undefined while it is not known (still
 * loading, or the read failed with no schedule seen). A failed read never reads as "none": kept
 * edits wait on a known schedule (DocumentPane recoverPending), so they are not put into a draft
 * a schedule may lock (barkpark#26645). A schedule seen before a failed refetch still counts.
 */
export function scheduleOf(q: {isPending: boolean; isError: boolean; data?: ScheduleState}): Schedule | null | undefined {
  if (q.isError) return q.data?.schedule ?? undefined
  return q.isPending ? undefined : (q.data?.schedule ?? null)
}

/**
 * Whether Restore keeps a deleted doc's kept edits held (reapply `held`) rather than writing them
 * into the restored draft: while it is scheduled, or its schedule could not be read (undefined).
 */
export const keptEditsHeld = (state: ScheduleState | undefined) => !state || state.schedule?.status === 'scheduled'

/**
 * Restore's guard: reads the schedule now, never from the cache (staleTime 0; the pane's query keeps
 * it 10 s), so one set moments ago holds the kept edits too, and an unreadable one holds them.
 */
export async function heldOnRestore<K extends readonly unknown[]>(qc: QueryClient, query: FetchQueryOptions<ScheduleState, Error, ScheduleState, K>) {
  return keptEditsHeld(await qc.fetchQuery({...query, staleTime: 0}).catch(() => undefined))
}

/**
 * A 404 is a Barkpark without /v1/data/schedules: no Schedule action. Otherwise the
 * document's pending schedule (Barkpark keeps at most one), else its paused one (Sanity's
 * "Pause to edit", barkpark#23198), if any. The list is read with every status.
 */
export function readSchedules(status: number, body: unknown): ScheduleState {
  if (status === 404) return {supported: false, schedule: null}
  if (status < 200 || status >= 300) throw new Error(`Could not read the schedule (${status})`)
  const schedules = (body as {result?: {schedules?: Schedule[]}} | null)?.result?.schedules ?? []
  return {supported: true, schedule: schedules.find((s) => s.status === 'scheduled') ?? [...schedules].reverse().find((s) => s.status === 'paused') ?? null}
}

/**
 * The Releases list, from several reads of Barkpark's list: it answers at most 500 rows
 * and does not page, so a dataset with 500 cancelled or finished schedules pushes the
 * pending ones off `status=all` (task-3799d35d4e2c2911). Pending and paused are read on
 * their own and come first; each schedule once.
 */
export function mergeSchedules(...lists: Schedule[][]): Schedule[] {
  const byId = new Map<string, Schedule>()
  for (const s of lists.flat()) if (!byId.has(s._id)) byId.set(s._id, s)
  return [...byId.values()]
}

/**
 * One read of the list: its rows, and where the next page starts. A Barkpark that pages
 * (barkpark#23803) says `result.page.nextOffset`, null on the last page; an older one has no
 * `page`, and then there is no next page to offer (it answered its first 500 rows).
 */
export function readPage(body: unknown): {schedules: Schedule[]; next: number | null} {
  const result = (body as {result?: {schedules?: Schedule[]; page?: {nextOffset?: unknown}}} | null)?.result
  const next = result?.page?.nextOffset
  return {schedules: result?.schedules ?? [], next: typeof next === 'number' && next > 0 ? next : null}
}

export type RescheduleStep = 'pause' | 'resume'

/**
 * Sanity's "Edit schedule": the calls that move a schedule to a new time, keeping it
 * (no delete). A paused one is resumed at the new time; an active one is paused first,
 * as Barkpark resumes only a paused schedule (barkpark#23198). Finished ones: none (null).
 */
export function rescheduleSteps(status: string): RescheduleStep[] | null {
  if (status === 'paused') return ['resume']
  if (status === 'scheduled') return ['pause', 'resume']
  return null
}

export type ReleasesTab = 'active' | 'paused' | 'archived'
export type RowAction = 'publish' | 'edit' | 'pause' | 'delete'

/**
 * What a Releases row's menu offers. Finished schedules (Archived): nothing. A pending or
 * paused one whose document read came back empty ('missing') will fail at its time, so it
 * offers Delete schedule only; nothing while the read is still out ('loading').
 */
export function rowActions(tab: ReleasesTab, doc: 'loading' | 'missing' | 'found'): RowAction[] {
  if (tab === 'archived' || doc === 'loading') return []
  if (doc === 'missing') return ['delete']
  return tab === 'active' ? ['publish', 'edit', 'pause', 'delete'] : ['publish', 'edit', 'delete']
}
