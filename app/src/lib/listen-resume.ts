// Where the server's listen hub (server/listen.ts) resumes Barkpark's stream: the
// Last-Event-ID it sends when it opens the stream again, and the event log that id is in.
//
// Every frame that carries an id moves it on, but the welcome only does when there is
// none yet. Barkpark's welcome carries its newest event id, and on a resume it comes
// before the frames it replays. Taking it then claimed frames not yet heard: a stream
// that ended between the welcome and the end of the replay (a dropped socket, or the
// hub's own refresh) came back at the head, Barkpark replayed nothing, and the missed
// writes never reached a page (task-fe195c533c697cdb, CI run 44414126154).
//
// Barkpark's `replay-finished` frame (#36610, docs/contracts/listen-stream.md) ends the
// replay with the newest id it read, sent to this reader or not. It moves the resume
// point there: a person who may not read some writes no longer has them scanned again on
// every reconnect, since only frames they may read carry an id.
//
// The welcome's `eventLogId` names the log. Another one (another instance, a reset or
// restored database) means the held id and the hub's frames are from the old log: the hub
// starts over at the new log's head, with an empty buffer, and the pages read again.
// The welcome's id is the newest event in the hub's scope, not just those this reader may
// see, so on the same log it is never below an id the hub took from it. A welcome below
// the held id therefore means the log started over without saying so: a Barkpark that
// sends no `eventLogId`, or a dataset's events removed and seeded again in the same
// database. The held id is from the old run, so the welcome's is taken.

/** The id to resume at after a frame (`event`, `id`) arrives, holding `held` before it. */
export function resumeAt(held: string | null, event: string, id: string | null): string | null {
  if (!id) return held
  if (event !== 'welcome' || held === null) return id
  const head = Number(id)
  return Number.isFinite(head) && head < Number(held) ? id : held
}

/**
 * The hub's place in Barkpark's stream: the id to resume at, and the event log it is in
 * (null: not named yet). `stale`: this stream's replay ran on the old log's id, so its
 * replay-finished is not a place in the new log.
 */
export type Cursor = {at: string | null; log: string | null; stale?: boolean}

const field = (data: string, key: string): unknown => {
  try {
    return (JSON.parse(data) as Record<string, unknown> | null)?.[key]
  } catch {
    return undefined
  }
}

/**
 * The cursor after a frame (`event`, `id`, its `data`). `restart`: the welcome named
 * another event log, so the hub empties its buffer and the pages read again (startOver).
 * A Barkpark that sends neither `eventLogId` nor `replay-finished` moves it as resumeAt does.
 */
export function onFrame(held: Cursor, event: string, id: string | null, data: string): {cursor: Cursor; restart: boolean} {
  if (event === 'welcome') {
    const named = field(data, 'eventLogId')
    const log = typeof named === 'string' && named ? named : null
    // The replay after this welcome reads the new log from the old log's id, and an empty
    // one ends with that id: its replay-finished is skipped (stale).
    if (log && held.log && log !== held.log) return {cursor: {at: id || null, log, stale: true}, restart: true}
    return {cursor: {at: resumeAt(held.at, event, id), log: log ?? held.log}, restart: false}
  }
  if (event === 'replay-finished') {
    if (held.stale) return {cursor: {at: held.at, log: held.log}, restart: false}
    const read = field(data, 'lastEventId')
    const at = typeof read === 'number' && Number.isSafeInteger(read) && read >= 0 ? String(read) : held.at
    return {cursor: {at, log: held.log}, restart: false}
  }
  return {cursor: {...held, at: resumeAt(held.at, event, id)}, restart: false}
}

/** Start the hub over on a new event log: no frame it holds is in it, and every open page reads again. */
export function startOver(hub: {buffer: unknown[]; knownFrom: number | null; lastFrameFor: Map<string, number>; subscribers: Iterable<{send: (frame: string) => void}>}) {
  hub.buffer.length = 0
  hub.knownFrom = null
  hub.lastFrameFor.clear()
  for (const sub of hub.subscribers) sub.send('event: reset\ndata: {}\n\n')
}
