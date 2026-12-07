// A toast's timer that stops while the editor holds the toast (pointer on it, focus in it,
// its Details open) and, once let go, runs only the time that was left: WCAG 2.2.1, timing
// adjustable. Pure bookkeeping; components/Toasts.tsx drops the toast when `expire` fires.

/** The clock the timers read and schedule on; tests pass a fake one. */
export type Clock = {now: () => number; set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void}

const realClock: Clock = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

type Entry = {left: number; since: number; handle?: unknown; holds: Set<string>}

export function toastTimers(expire: (id: number) => void, clock: Clock = realClock) {
  const all = new Map<number, Entry>()
  // Time left: while running, less what has passed since it last started.
  const leftOf = (e: Entry) => (e.holds.size ? e.left : Math.max(0, e.left - (clock.now() - e.since)))
  const run = (id: number, e: Entry) => {
    e.since = clock.now()
    e.handle = clock.set(() => {
      all.delete(id)
      expire(id)
    }, e.left)
  }
  /** Stops a toast's timer for good (closed, or replaced by one with its key). */
  const clear = (id: number) => {
    const e = all.get(id)
    if (e) clock.clear(e.handle)
    all.delete(id)
  }
  return {
    clear,
    /** Starts (or restarts) `id`'s timer; returns the ms it runs. */
    start(id: number, ms: number) {
      clear(id)
      const e: Entry = {left: ms, since: 0, holds: new Set()}
      all.set(id, e)
      run(id, e)
      return ms
    },
    /** Holds `id` for a reason ('hover', 'focus', 'details'); returns the ms left, or undefined for no timer. */
    pause(id: number, why: string) {
      const e = all.get(id)
      if (!e) return undefined
      if (!e.holds.size) {
        clock.clear(e.handle)
        e.handle = undefined
        e.left = leftOf(e)
      }
      e.holds.add(why)
      return e.left
    },
    /** Lets go of one reason; the timer runs again, for the time left, once no reason holds it. */
    resume(id: number, why: string) {
      const e = all.get(id)
      if (!e) return undefined
      if (e.holds.delete(why) && !e.holds.size) run(id, e)
      return leftOf(e)
    },
    paused: (id: number) => !!all.get(id)?.holds.size,
  }
}
