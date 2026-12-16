import type {QueryClient, QueryKey} from '@tanstack/react-query'
import {getPath, setPath} from './paths.ts'
import {hasToday, resolveToday} from './today.ts'
import {keyedValue} from './template-resolve.ts'

// G2 (task-a34b8c24295dd488): the one place a new document's values get "$today" resolved.
// edits.ts's draftNew and createDoc call it, so every way to start a document goes through
// it: a "+", a template, a reference field's Create, a reload before the first edit
// (template=…), a singleton's first open, Duplicate (whose values are all `asIs`).
//
// The zone is the workspace's, as Barkpark resolves it on an API create; a workspace with no
// zone reads UTC, Barkpark's own fallback (never the editor's zone). When the zone cannot be
// known (the locale read failed, or the server render's provisional stand-in got no answer
// within ZONE_WAIT_MS, or the browser is offline), the Studio does not guess: the schema's own
// token fields are left out, and Barkpark fills them on create from the same initial values,
// in its zone (it keeps a caller's values over its own, so absent means Barkpark's). A desk
// list's or a template's values exist only here, so those read UTC then. Barkpark merges
// objects on create, so an Add item preset can leave schema token siblings out while
// sending the nested reference.

/** A new document's values, by where they come from. */
export type Start = {
  /** The type's own initialValues: Barkpark has them too, and fills them on create. */
  schema?: Record<string, unknown>
  /** Schema defaults bundled with a field the Studio writes at `path`, such as an incoming reference. */
  schemaPreset?: {values: Record<string, unknown>; path: string}
  /** Type defaults for a template start. Omitted paths go as null on create. */
  templateInitial?: Record<string, unknown>
  /** A desk list's initialValues or a studio.config template's: only the Studio has them. */
  local?: Record<string, unknown>
  /** What the person typed (a reference's search text), or a copy: never resolved. */
  asIs?: Record<string, unknown>
}

/** The locale read: `localeQuery` in the app; a test passes its own. */
export type LocaleRead = {queryKey: QueryKey; queryFn?: unknown}
type LocaleData = {provisional?: true; zoneUnknown?: true; timeZone?: string} | undefined

const UTC = 'Etc/UTC'

/** How long a new document waits for the real locale read: then it opens with the fallback. */
export const zoneWait = {ms: 2000}

/**
 * How long a held zone counts for a new document. The locale read is held for the tab
 * (localeQuery's staleTime: Infinity), so a zone changed in the workspace, or a read that
 * failed (`zoneUnknown`), would hold until a reload: past this, a new document asks again.
 */
export const zoneFresh = {ms: 60_000}

/** The workspace's zone (UTC when it has none), or null when it cannot be known. */
const zoneOf = (d: LocaleData): string | null => (!d || d.provisional || d.zoneUnknown ? null : (d.timeZone ?? UTC))

/** Barkpark merges objects, so omit individual token fields. Arrays are replaced as a whole. */
function deferToday(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).flatMap(([key, value]) => {
    if (!hasToday(value)) return [[key, value]]
    if (!value || typeof value !== 'object' || Array.isArray(value)) return []
    return [[key, deferToday(value as Record<string, unknown>)]]
  }))
}

/** `start` merged in source order with "$today" resolved in `zone` and list items keyed (keyedValue). */
export function startedWith(start: Start, zone: string | null, now: Date): Record<string, unknown> {
  const {schema = {}, schemaPreset, local = {}, asIs = {}} = start
  const own = zone ? resolveToday(schema, now, zone) : Object.fromEntries(Object.entries(schema).filter(([, v]) => !hasToday(v)))
  let preset = schemaPreset?.values
  if (schemaPreset && !zone) {
    const {values, path} = schemaPreset
    preset = setPath(deferToday(values), path, getPath(values, path))
  }
  return {...keyedValue(own), ...keyedValue(resolveToday({...preset, ...local}, now, zone ?? UTC)), ...asIs}
}

/**
 * Hands `put` the new document's values: at once when the zone is known and fresh (the root
 * loader, or a new document within `zoneFresh.ms`, has read it) or nothing holds a token; else
 * after the locale read, or `zoneWait.ms`. A read that fails or is late keeps a held zone.
 */
export function startValues(qc: QueryClient, read: LocaleRead, start: Start, put: (values: Record<string, unknown>) => void, now = new Date()): void {
  if (!hasToday(start.schema) && !hasToday(start.schemaPreset?.values) && !hasToday(start.local)) return put(startedWith(start, UTC, now))
  const held = qc.getQueryData<LocaleData>(read.queryKey)
  const known = zoneOf(held)
  if (known && Date.now() - qc.getQueryState(read.queryKey)!.dataUpdatedAt < zoneFresh.ms) return put(startedWith(start, known, now))
  // fetchLocale answers a failure as {locale: 'en', zoneUnknown: true}: over a known locale that
  // would turn the Studio English and drop its zone, so it throws instead and the cache keeps it.
  const ask = read.queryFn as ((ctx: unknown) => Promise<LocaleData>) | undefined
  const keepKnown = known && ask ? {queryFn: async (ctx: unknown) => {
    const d = await ask(ctx)
    if (d?.zoneUnknown) throw new Error('locale read failed: the held zone is kept')
    return d
  }} : {}
  const answer = qc.fetchQuery({...(read as Parameters<QueryClient['fetchQuery']>[0]), ...keepKnown, staleTime: 0, retry: false}).then((d) => zoneOf(d as LocaleData) ?? known, () => known)
  const late = new Promise<string | null>((go) => setTimeout(go, zoneWait.ms, known))
  void Promise.race([answer, late]).then((zone) => put(startedWith(start, zone, now)))
}

/**
 * A new array item's starting values: its member's `initialValue` with "$today" resolved in
 * the workspace `zone` (task-4a676e4c83835f8f). An item goes into an existing document as a
 * patch, so Barkpark cannot fill it later: a zone not known (undefined) reads UTC, Barkpark's
 * own fallback. Not an object: no values.
 */
export function memberStart(initial: unknown, zone: string | undefined, now = new Date()): Record<string, unknown> {
  return initial && typeof initial === 'object' && !Array.isArray(initial) ? resolveToday(initial as Record<string, unknown>, now, zone ?? UTC) : {}
}

/** The workspace's zone as the locale read holds it now, for a value made at once (an array item); undefined when not known. */
export const heldZone = (qc: QueryClient, read: LocaleRead): string | undefined => zoneOf(qc.getQueryData<LocaleData>(read.queryKey)) ?? undefined
