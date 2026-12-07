/**
 * The footer's Publish button after a publish, as Sanity's PublishAction: "Publishing…" while it
 * runs, then "Published" with a check for a few seconds, then "Publish" again. The next edit
 * ends "Published" at once. Kept per document, so the button and Ctrl+Alt+P share it.
 */
export type PublishPhase = 'idle' | 'publishing' | 'published'

/** How long "Published" stays (Sanity's: a few seconds). */
export const PUBLISHED_MS = 3000

/**
 * What the Publish button and Ctrl+Alt+P both need, as Sanity's (a shortcut does nothing while
 * its action is disabled): the right to publish, no publish running or just done, no paused schedule.
 */
export function canPublishNow({canPublish, phase, paused}: {canPublish: boolean; phase: PublishPhase; paused: boolean}) {
  return canPublish && phase === 'idle' && !paused
}

export type PhaseClock = {set: (fn: () => void, ms: number) => unknown; clear: (timer: unknown) => void}

const realClock: PhaseClock = {set: (fn, ms) => setTimeout(fn, ms), clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)}

export function publishPhases(clock: PhaseClock = realClock, ms = PUBLISHED_MS) {
  const phases = new Map<string, PublishPhase>()
  const timers = new Map<string, unknown>()
  const listeners = new Set<() => void>()
  const phase = (id: string): PublishPhase => phases.get(id) ?? 'idle'
  const go = (id: string, next: PublishPhase) => {
    if (timers.has(id)) (clock.clear(timers.get(id)), timers.delete(id))
    if (next === 'published') timers.set(id, clock.set(() => (timers.delete(id), go(id, 'idle')), ms))
    if (phase(id) === next) return
    if (next === 'idle') phases.delete(id)
    else phases.set(id, next)
    for (const listener of [...listeners]) listener()
  }
  /** The publish ended: published, or not (a rule's error, a refusal) and back to "Publish". */
  const finish = (id: string, published: boolean) => {
    if (phase(id) === 'publishing') go(id, published ? 'published' : 'idle')
  }
  return {
    phase,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    start: (id: string) => go(id, 'publishing'),
    finish,
    /** An edit after the publish: "Publish" again at once. */
    edited(id: string) {
      if (phase(id) === 'published') go(id, 'idle')
    },
    /** Runs `work` (true once it published) as the document's publish; its error is passed on. */
    async track(id: string, work: () => Promise<boolean>) {
      go(id, 'publishing')
      let published = false
      try {
        published = await work()
      } finally {
        finish(id, published)
      }
    },
  }
}

/** The studio's: every pane's footer reads the same document's phase. */
export const publishes = publishPhases()
