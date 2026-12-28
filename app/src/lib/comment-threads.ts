// J40: the comment model, without the server (so tests and the page can share it).

export const COMMENT_TYPE = 'studioComment'
export type CommentStatus = 'open' | 'resolved'
export type Comment = {
  _id: string
  _draft?: boolean
  documentId: string
  documentType: string
  fieldPath: string
  threadId: string
  parentCommentId?: string
  message: string
  authorEmail: string | null
  /** open / resolved, on a thread's first comment (`status` is Barkpark's own document field). */
  state?: CommentStatus
  createdAt: string
  editedAt?: string
  /** Who the message @-mentions (emails), Sanity's mentions. */
  mentions?: string[]
  /** Sanity's reactions: who reacted with what (one of REACTIONS). */
  reactions?: Reaction[]
  /** Sanity's inline comments: the span of body text a thread is on, as canvas Points. */
  selection?: CommentSelection
  /** The text it was on when written (Sanity's contentSnapshot). */
  contentSnapshot?: string
  /** A Portable Text span's text as last saved with it (edits inside it change it): a fresh read checks the span is still on it. */
  selectionText?: string
  /** That text has since been deleted: the thread stays, its highlight goes. */
  textDeleted?: boolean
}
/** A spot in a canvas body (Barkpark EMBED-CONTRACT, Shared carets). */
export type Point = {blockId: string; path?: string; offset: number}
export type CommentSelection = {anchor: Point; head: Point}
export type Reaction = {_key: string; shortName: string; userId: string | null; addedAt: string}

/** Sanity's six comment reactions (COMMENT_REACTION_OPTIONS), in its order. */
export const REACTIONS: {shortName: string; title: string; emoji: string}[] = [
  {shortName: ':+1:', title: 'Thumbs up', emoji: '👍'},
  {shortName: ':-1:', title: 'Thumbs down', emoji: '👎'},
  {shortName: ':heart:', title: 'Heart', emoji: '❤️'},
  {shortName: ':rocket:', title: 'Rocket', emoji: '🚀'},
  {shortName: ':heavy_plus_sign:', title: 'Heavy plus sign', emoji: '➕'},
  {shortName: ':eyes:', title: 'Eyes', emoji: '👀'},
]

/** A reaction added by `user`, or taken back when they already gave it (Sanity's toggle). A shortName outside REACTIONS changes nothing. */
export function toggleReaction(reactions: Reaction[] = [], shortName: string, user: string | null, now = new Date().toISOString()): Reaction[] {
  if (!REACTIONS.some((r) => r.shortName === shortName)) return reactions
  const mine = reactions.find((r) => r.shortName === shortName && r.userId === user)
  return mine ? reactions.filter((r) => r !== mine) : [...reactions, {_key: `${shortName}-${now}`.replace(/[^\w-]/g, ''), shortName, userId: user, addedAt: now}]
}

/**
 * A cached comment list with one comment's reaction toggled for `user`, as the server
 * will toggle it: a click shows at once (Sanity applies a reaction locally first). The
 * list is left as it was, so a refused write can put it back. A list without that
 * comment (or no list yet) comes back unchanged.
 */
export function withReaction<C extends Pick<Comment, '_id' | 'reactions'>>(comments: C[] | undefined, id: string, shortName: string, user: string | null, now?: string): C[] | undefined {
  if (!Array.isArray(comments) || !comments.some((c) => c._id === id)) return comments
  return comments.map((c) => (c._id === id ? {...c, reactions: toggleReaction(c.reactions, shortName, user, now)} : c))
}

/** Reactions grouped as Sanity shows them: in REACTIONS order, each with who gave it. */
export const reactionGroups = (reactions: Reaction[] = []) =>
  REACTIONS.flatMap((r) => {
    const users = reactions.filter((x) => x.shortName === r.shortName).map((x) => x.userId)
    return users.length ? [{...r, users}] : []
  })
export type Thread = {root: Comment; replies: Comment[]; status: CommentStatus}

// J66: a task's thread is the same comment document with the task as its target
// (`documentId` the task's id, `documentType` the task type). One store, two kinds of target.
export const TASK_TARGET = 'studioTask'
export type CommentTarget = 'document' | 'task'
export const targetOf = (c: Pick<Comment, 'documentType'>): CommentTarget => (c.documentType === TASK_TARGET ? 'task' : 'document')
/**
 * The comments one kind of target may show. A document's Comments panel, its field counts
 * and its inline ranges ask for 'document': a task's thread never reaches them, whatever
 * id it carries.
 */
export const commentsOn = <C extends Pick<Comment, 'documentType'>>(comments: C[], target: CommentTarget): C[] => comments.filter((c) => targetOf(c) === target)

/** Threads in the order Sanity lists them: by field, then oldest first. */
export function threadsOf(comments: Comment[]): Thread[] {
  // Replies by their thread in one pass: per root over every comment was 120,000 steps for
  // 200 threads of three, each time the doc pane drew.
  const replies = new Map<string, Comment[]>()
  for (const c of comments) if (c.parentCommentId) replies.set(c.parentCommentId, [...(replies.get(c.parentCommentId) ?? []), c])
  return comments.filter((c) => !c.parentCommentId).map((root) => ({root, replies: replies.get(root._id) ?? [], status: root.state ?? 'open'}))
}

/** Replies a folded thread still shows: the newest few, as Sanity's comments list does. */
export const SHOWN_REPLIES = 5

/**
 * A long thread's replies, folded: the newest SHOWN_REPLIES shown, the older ones behind
 * an "N more replies" button. `expanded` shows them all, and so does `keep`, a reply that
 * must be drawn (the one a #comment- link points at), when it is among the older ones.
 */
export function foldReplies<C extends Pick<Comment, '_id'>>(replies: C[], expanded: boolean, keep?: string | null): {shown: C[]; hidden: C[]} {
  const cut = replies.length - SHOWN_REPLIES
  if (expanded || cut <= 0 || (keep && replies.slice(0, cut).some((r) => r._id === keep))) return {shown: replies, hidden: []}
  return {shown: replies.slice(cut), hidden: replies.slice(0, cut)}
}

/** Painted in the body: an open thread on a span of text that is still there. */
const painted = (th: Thread, fieldPath: string) => th.status === 'open' && th.root.fieldPath === fieldPath && !!th.root.selection && !th.root.textDeleted

/**
 * The canvas's comment ranges for one field. `live` holds the Points the canvas has
 * mapped through edits since; they win over the saved ones, which may lag behind.
 */
export function commentRangesOf(threads: Thread[], fieldPath: string, active: string | undefined, live: ReadonlyMap<string, CommentSelection>) {
  return threads.filter((th) => painted(th, fieldPath)).map((th) => ({...(live.get(th.root._id) ?? th.root.selection!), id: th.root._id, ...(th.root._id === active ? {active: true} : {})}))
}

const samePoint = (a: Point, b: Point) => a.blockId === b.blockId && (a.path ?? '') === (b.path ?? '') && a.offset === b.offset

/**
 * What to save after the canvas moved or dropped ranges: each thread's new Points, or
 * null when its text is gone. Only a range the canvas once painted (`seen`) counts as
 * gone: one it never placed (blocks it has not loaded yet) is left alone.
 */
export function rangeMoves(threads: Thread[], fieldPath: string, live: ({id: string} & CommentSelection)[], seen: ReadonlySet<string>): {id: string; selection: CommentSelection | null}[] {
  const byId = new Map(live.map((r) => [r.id, r]))
  return threads.filter((th) => painted(th, fieldPath)).flatMap((th): {id: string; selection: CommentSelection | null}[] => {
    const now = byId.get(th.root._id)
    const was = th.root.selection!
    if (!now) return seen.has(th.root._id) ? [{id: th.root._id, selection: null}] : []
    return samePoint(now.anchor, was.anchor) && samePoint(now.head, was.head) ? [] : [{id: th.root._id, selection: {anchor: now.anchor, head: now.head}}]
  })
}

/**
 * After a send, the composer takes the keyboard back only when nobody took it elsewhere
 * meanwhile: focus still in the box, or on nothing (the box was disabled while sending).
 * An editor who clicked into a field while the comment was on its way keeps typing there.
 */
export const composerKeepsFocus = (active: unknown, box: unknown, body: unknown): boolean => active == null || active === box || active === body

// Mentions (J40), as Sanity's: "@" opens the list of users; a pick puts @<email> in
// the text, shown as a chip with the name. Emails are what Barkpark knows people by.
const MENTION = /@([^\s@]+@[^\s@]+\.[^\s@.,;:!?)]+)/g

/** The emails a message mentions, once each. */
export const mentionsIn = (message: string) => [...new Set([...message.matchAll(MENTION)].map((m) => m[1]!))]

/** A message as text and mentions, in order. */
export function messageParts(message: string): ({text: string} | {mention: string})[] {
  const out: ({text: string} | {mention: string})[] = []
  let at = 0
  for (const m of message.matchAll(MENTION)) {
    if (m.index! > at) out.push({text: message.slice(at, m.index)})
    out.push({mention: m[1]!})
    at = m.index! + m[0].length
  }
  if (at < message.length) out.push({text: message.slice(at)})
  return out
}

/** If the caret is in an "@…" being typed (at the start or after a space): where it starts and the query. */
export function mentionAt(text: string, caret: number): {start: number; query: string} | null {
  const before = text.slice(0, caret)
  const m = /(^|\s)@([^\s@]*)$/.exec(before)
  return m ? {start: caret - m[2]!.length - 1, query: m[2]!} : null
}

// A pick replaces the query that opened the menu, even if the caret has since moved.
export function pickMention(text: string, {start, query}: {start: number; query: string}, email: string) {
  const end = start + 1 + query.length
  if (text.slice(start, end) !== `@${query}`) return null
  // insertMention supplies the space after the name.
  return insertMention(text, start, text[end] === ' ' ? end + 1 : end, email)
}

/** Put @<email> in place of the "@query" from `start` to `caret`; the caret goes after it. */
export function insertMention(text: string, start: number, caret: number, email: string): {text: string; caret: number} {
  const chip = `@${email} `
  return {text: text.slice(0, start) + chip + text.slice(caret), caret: start + chip.length}
}

/**
 * J49, Sanity's Viewer may comment: Barkpark lets a read seat write comments when the
 * comment type's schema opts in (`readerWrites`, Barkpark #22790): create, and resolve
 * through the listed fields. Older Barkparks, or a schema without it, keep viewers out.
 */
export function readersMayComment(schema: {readerWrites?: unknown; reader_writes?: unknown} | undefined): boolean {
  const rule = (schema?.readerWrites ?? schema?.reader_writes) as {create?: unknown; patchFields?: unknown} | undefined
  return rule?.create === true && Array.isArray(rule.patchFields) && rule.patchFields.includes('state')
}

/**
 * Mod+Alt+M, as other editors' "add comment": the offer's button without the mouse. True when
 * the key press is Ctrl or Cmd with Alt and M (by its place on the keyboard: Alt changes the
 * letter on a Mac), pressed inside `el`, while an offer is there that may start a comment.
 * Shared by the canvas body (InlineComments) and Portable Text fields (PtInlineComments).
 */
export function startsInlineComment(
  e: {code: string; altKey: boolean; metaKey: boolean; ctrlKey: boolean; target: unknown},
  el: {contains(node: never): boolean} | null | undefined,
  offer: {overlap: boolean} | null | undefined,
): boolean {
  if (e.code !== 'KeyM' || !e.altKey || !(e.metaKey || e.ctrlKey)) return false
  return !!el && e.target != null && el.contains(e.target as never) && !!offer && !offer.overlap
}
