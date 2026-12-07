// J66: the task model and its activity log, without the server (so tests and the page share it).
//
//   history rows (newest first) ──snapshotRows──▶ the rows worth reading, oldest first
//   their contents (snapshots)  ──taskChanges───▶ one change per field that differs
//   changes + comment threads   ──activityFeed──▶ the Activity list, oldest first
//
// Nothing is stored for the log: it is read back from the task document's own revisions,
// as Sanity reads its transaction log (trackFieldChanges, groupChanges).

import {mentionsIn, type Thread} from './comment-threads.ts'

export const TASK_TYPE = 'studioTask'
/** `draft`: started and not created yet; only its author is sent it (lib/tasks.ts). */
export type TaskState = 'open' | 'done' | 'draft'
export type Task = {
  _id: string
  _rev?: string
  title: string
  description?: string
  /** The document the task is about. */
  target?: {_type: 'reference'; _ref: string} | null
  targetType?: string | null
  /** An editor's email. */
  assignee?: string | null
  /** yyyy-mm-dd */
  dueAt?: string | null
  subscribers?: string[]
  state: TaskState
  createdBy?: string | null
  createdAt: string
}
export type TaskInput = {
  title: string
  description?: string
  target?: {id: string; type: string} | null
  assignee?: string | null
  dueAt?: string | null
}

/** The creator, the assignee, whoever changes or comments, whoever is mentioned: once each. */
export const followers = (...emails: (string | null | undefined)[]) => [...new Set(emails.filter((e): e is string => !!e))]

/**
 * Who a task's own fields make followers (Sanity's: the creator or whoever changes it, the
 * assignee, and everyone its description mentions, as a comment's mentions follow it).
 */
export const taskFollowers = (me: string | null | undefined, assignee: string | null | undefined, description: string | null | undefined) => followers(me, assignee, ...mentionsIn(description ?? ''))

/**
 * A change to a task that depends on what it holds now (its followers): read it, write the
 * change fenced on the revision read, and when someone else wrote in between ('stale'),
 * read again and try again. Two editors who follow at the same moment are both kept: the
 * unfenced write kept only the last one.
 */
export async function fencedChange<T extends {_rev?: string}>(read: () => Promise<T | null>, write: (now: T) => Promise<'ok' | 'stale' | 'same'>, tries = 6): Promise<T | null> {
  for (let i = 0; i < tries; i++) {
    const now = await read()
    if (!now) return null
    if ((await write(now)) !== 'stale') return now
  }
  throw new Error('The task kept changing. Try again.')
}

/**
 * Every task, `size` at a time (twenty pages at most), each once. The pages are newest
 * first, so a task created between two reads pushes the rest down a place and the last of
 * one page comes back as the first of the next: a repeated id is kept once.
 */
export async function readTaskPages<T extends {_id: string}>(read: (offset: number) => Promise<{documents: T[]; hasMore?: boolean}>, size: number): Promise<T[]> {
  const seen = new Set<string>()
  const docs: T[] = []
  for (let page = 0; page < 20; page++) {
    const {documents, hasMore} = await read(page * size)
    for (const doc of documents) {
      if (seen.has(doc._id)) continue
      seen.add(doc._id)
      docs.push(doc)
    }
    if (!hasMore || documents.length < size) break
  }
  return docs
}

/**
 * A text box of the open task (its title, its description). `typed` is what the editor has
 * put in it and not saved yet; null while they have not touched it. An untouched box shows
 * the task as it is now, so another editor's save shows in it and is never written back;
 * only a box the editor changed is unsaved, and saves the editor's text.
 */
export const boxShows = (typed: string | null, saved: string) => typed ?? saved
/** What leaving the box writes: nothing when untouched, unchanged, or (a title) empty. */
export function boxSaves(typed: string | null, saved: string, required = false): string | undefined {
  if (typed === null) return undefined
  const text = required ? typed.trim() : typed
  return text === saved || (required && !text) ? undefined : text
}

/** Sanity's Duplicate task: the same task, "(copy)" after its title (in the studio's language), to do again. */
export const duplicateOf = (task: Pick<Task, 'title' | 'description' | 'target' | 'targetType' | 'assignee' | 'dueAt'>, t: (en: string) => string = (en) => en): TaskInput => ({
  title: `${task.title} ${t('(copy)')}`,
  description: task.description ?? '',
  target: task.target ? {id: task.target._ref, type: task.targetType ?? ''} : null,
  assignee: task.assignee ?? null,
  dueAt: task.dueAt ?? null,
})

// The English errors lib/tasks.ts throws, each with the words a toast shows in the studio's
// language; the status code in brackets is dropped (it says nothing to an editor).
const TASK_ERRORS: [RegExp, string][] = [
  [/^Could not save the task \(\d+\)$/, 'The task was not saved. Try again.'],
  [/^Could not load the tasks \(\d+\)$/, 'Could not load tasks.'],
  [/^Could not load the task \(\d+\)$/, 'Could not load the task.'],
  [/^Task not found \(\d+\)$/, 'The task was not found. It may have been deleted.'],
  [/^Could not load the activity \(\d+\)$/, 'Could not load the activity'],
  [/^Could not load the comments \(\d+\)$/, 'Could not load the comments'],
  [/^The task kept changing\. Try again\.$/, 'The task kept changing. Try again.'],
  [/^Title is required$/, 'Title is required'],
]
/** A task error's words for an editor, translated; undefined for a message this does not know. */
export function taskErrorWords(message: string, t: (en: string) => string): string | undefined {
  const known = TASK_ERRORS.find(([re]) => re.test(message))
  return known && t(known[1])
}
/** What a task toast or form shows for a thrown error: its translated words, else the message as is. */
export const taskErrorText = (e: unknown, t: (en: string) => string) => {
  const message = (e as Error)?.message ?? String(e)
  return taskErrorWords(message, t) ?? message
}

/** One row of the task's history (Barkpark /v1/data/history). */
export type TaskRevision = {id: string; action: string; status: 'draft' | 'published'; timestamp: string; rev?: string; actor?: string | null; actorId?: string}

const PAIR_MS = 5_000
/**
 * The history rows whose content the log needs, oldest first. The studio saves a task as
 * a draft write and its publish in one request: two rows with the same content, so the
 * draft row right under its own publish is not read (half the reads). A draft row on its
 * own (a write from outside that published nothing) stays. Deletes hold no content.
 */
export function snapshotRows(revisions: TaskRevision[]): TaskRevision[] {
  const rows = revisions.filter((r) => r.action !== 'delete' && r.action !== 'unpublish')
  return rows
    .filter((r, i) => {
      const newer = rows[i - 1]
      const paired = r.status === 'draft' && newer?.action === 'publish' && newer.actorId === r.actorId && Date.parse(newer.timestamp) - Date.parse(r.timestamp) < PAIR_MS
      return !paired
    })
    .reverse()
}

export type TaskField = 'state' | 'target' | 'dueAt' | 'assignee' | 'description' | 'title'
// Sanity's order of the fields it tracks (useActivityLog).
const FIELDS: TaskField[] = ['title', 'description', 'dueAt', 'assignee', 'state', 'target']
export type TaskSnapshot = {at: string; actor?: string | null; content: Partial<Record<TaskField, unknown>>}
export type TaskChange = {field: TaskField; from: string | null; to: string | null; at: string; actor: string | null}

/** A field as the log compares it: nothing, an empty text and a missing key are the same; a target is its document. */
const read = (content: TaskSnapshot['content'], field: TaskField): string | null => {
  const v = content[field]
  if (field === 'target') return (v as {_ref?: string} | null | undefined)?._ref || null
  return typeof v === 'string' && v !== '' ? v : null
}

const GROUP_MS = 120_000
/**
 * The changes between the task's snapshots (oldest first), as Sanity lists them: one per
 * field that differs from the snapshot before, by whoever wrote it. What happened while the
 * task was still a draft is not activity: the log starts at the snapshot that created it.
 * One person changing one field again within two minutes is one line (the last value), or
 * none when it ends where it started, even with other fields changed in between: the line
 * folded into is the field's newest, kept only when it is that person's (Sanity groups per
 * field and author).
 */
export function taskChanges(snapshots: TaskSnapshot[]): TaskChange[] {
  const created = snapshots.reduce((at, s, i) => (s.content.state === 'draft' ? i + 1 : at), 0)
  const out: TaskChange[] = []
  for (let i = created + 1; i < snapshots.length; i++) {
    const before = snapshots[i - 1]!
    const now = snapshots[i]!
    for (const field of FIELDS) {
      const from = read(before.content, field)
      const to = read(now.content, field)
      if (from === to) continue
      const actor = now.actor ?? null
      let j = out.length - 1
      while (j >= 0 && out[j]!.field !== field) j--
      const last = out[j]
      if (last && last.actor === actor && Math.abs(Date.parse(now.at) - Date.parse(last.at)) <= GROUP_MS) {
        // Set back to where it started (A, B, A): nothing changed, so no line.
        if (last.from === to) out.splice(j, 1)
        else (last.to = to), (last.at = now.at)
      } else out.push({field, from, to, at: now.at, actor})
    }
  }
  return out
}

export type ChangeKind = 'status' | 'target-set' | 'target-removed' | 'due-set' | 'due-changed' | 'due-removed' | 'assigned' | 'unassigned' | 'description' | 'title'
/** Which of Sanity's sentences a change reads as (getChangeDetails). */
export function changeKind(c: Pick<TaskChange, 'field' | 'from' | 'to'>): ChangeKind {
  switch (c.field) {
    case 'state':
      return 'status'
    case 'target':
      return c.to ? 'target-set' : 'target-removed'
    case 'dueAt':
      return !c.to ? 'due-removed' : c.from ? 'due-changed' : 'due-set'
    case 'assignee':
      return c.to ? 'assigned' : 'unassigned'
    default:
      return c.field
  }
}

export type FeedItem = {kind: 'change'; at: string; change: TaskChange} | {kind: 'thread'; at: string; thread: Thread}
/** The Activity list: field changes and comment threads together, oldest first (a thread sits where it began). */
export function activityFeed(changes: TaskChange[], threads: Thread[]): FeedItem[] {
  const items: FeedItem[] = [...changes.map((change): FeedItem => ({kind: 'change', at: change.at, change})), ...threads.map((thread): FeedItem => ({kind: 'thread', at: thread.root.createdAt, thread}))]
  return items.map((item, i) => ({item, i})).sort((a, b) => Date.parse(a.item.at) - Date.parse(b.item.at) || a.i - b.i).map((x) => x.item)
}
