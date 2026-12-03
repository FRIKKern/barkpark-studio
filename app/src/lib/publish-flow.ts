// The footer's Publish button, as Sanity's PublishAction: "Publishing…" while it runs, then
// "Published" with a check for a few seconds, then "Publish" again. The next edit ends
// "Published" at once. One state per document, so the button and Ctrl+Alt+P share it.

export type PublishPhase = 'idle' | 'publishing' | 'published'

/** How long "Published" stays (Sanity's is 4 s). */
export const PUBLISHED_MS = 4000

export function createPublishFlow(ms = PUBLISHED_MS) {
  const phases = new Map<string, PublishPhase>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const listeners = new Set<() => void>()

  const set = (id: string, phase: PublishPhase) => {
    clearTimeout(timers.get(id))
    timers.delete(id)
    if (phase === 'idle') phases.delete(id)
    else phases.set(id, phase)
    if (phase === 'published') timers.set(id, setTimeout(() => set(id, 'idle'), ms))
    listeners.forEach((l) => l())
  }

  return {
    phaseOf: (id: string): PublishPhase => phases.get(id) ?? 'idle',
    subscribe(l: () => void) {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    /**
     * Run a publish: "publishing" while `run` works; "published" when it resolves true,
     * back to idle when it resolves false (a rule stopped it) or throws (rethrown).
     */
    async run(id: string, run: () => Promise<boolean>): Promise<boolean> {
      set(id, 'publishing')
      try {
        const done = await run()
        set(id, done ? 'published' : 'idle')
        return done
      } catch (err) {
        set(id, 'idle')
        throw err
      }
    },
    /** An edit: "Published" ends at once (a running publish is left alone). */
    edited(id: string) {
      if (phases.get(id) === 'published') set(id, 'idle')
    },
  }
}

export const publishFlow = createPublishFlow()
