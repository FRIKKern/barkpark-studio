// e2e only (STUDIO_E2E_HOOKS=1, POST /api/e2e-listen {action: 'upload-hold', name, ms}): the next
// upload of the file `name` stops on its way to Barkpark after its first chunk, for up to `ms`,
// so a spec can press Cancel while the studio server is still sending it on (upload-cancel.spec).
// Against a Barkpark on loopback 12 MB go in some 20 ms, and the card with its Cancel was gone
// before the click. The upstream request is open and cut off by the Cancel (a body Barkpark
// never finishes), as on a slower link; the hold ends early on that abort, and on its time.
// Off, or for any other file: nothing is held and the body is the relay's own stream.
// Vite can evaluate this module again in the same Node process while a hold is armed.
// Bounded (task R9): at most MAX_HOLDS armed, the oldest dropped past that, and each expires
// on its own after its time plus GRACE_MS if no upload took it.
const key = Symbol.for('barkpark-studio.upload-holds')
type Hold = {ms: number; until: number}
const globals = globalThis as typeof globalThis & {[key]?: Map<string, Hold>}
const holds = globals[key] ??= new Map<string, Hold>()

const MAX_MS = 60_000
export const MAX_HOLDS = 32
export const GRACE_MS = 30_000

const prune = (now = Date.now()) => {
  for (const [name, h] of holds) if (h.until <= now) holds.delete(name)
}

/** Arm (or with ms 0 / null, disarm) a hold for the next upload of the file `name`. */
export function setUploadHold(name: string, ms: number | null) {
  holds.delete(name)
  if (!ms || ms <= 0) return
  const now = Date.now()
  prune(now)
  // Past the cap the oldest armed goes (a Map keeps insertion order).
  while (holds.size >= MAX_HOLDS) holds.delete(holds.keys().next().value!)
  const held = Math.min(ms, MAX_MS)
  holds.set(name, {ms: held, until: now + held + GRACE_MS})
}

/** How many holds are armed now (expired ones not counted). For tests. */
export function armedUploadHolds(): number {
  prune()
  return holds.size
}

/**
 * How long to hold the upload whose multipart body starts `head` (0: not at all). A hold fires
 * once: it is taken here. Only with STUDIO_E2E_HOOKS=1.
 */
export function uploadHoldFor(head: Uint8Array): number {
  if (process.env.STUDIO_E2E_HOOKS !== '1' || !holds.size) return 0
  prune()
  const text = new TextDecoder().decode(head.subarray(0, 4096))
  for (const [name, h] of holds) {
    if (!text.includes(`filename="${name}"`)) continue
    holds.delete(name)
    return h.ms
  }
  return 0
}

/**
 * `body` as it is, but after its first chunk it waits `ms`, or until `signal` aborts or the
 * stream is cancelled. Either ends the wait at once (its timer and abort listener gone), and
 * after it no chunk goes.
 */
export function heldBody(body: ReadableStream<Uint8Array>, ms: number, signal: AbortSignal): ReadableStream<Uint8Array> {
  if (ms <= 0) return body
  const reader = body.getReader()
  let chunks = 0
  let ended = false
  let stopWait: (() => void) | undefined
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      if (chunks++ === 1) {
        await new Promise<void>((go) => {
          if (signal.aborted || ended) return go()
          const done = () => {
            clearTimeout(timer)
            signal.removeEventListener('abort', done)
            stopWait = undefined
            go()
          }
          const timer = setTimeout(done, ms)
          signal.addEventListener('abort', done)
          stopWait = done
        })
      }
      if (ended) return
      if (signal.aborted) {
        ended = true
        void reader.cancel(signal.reason).catch(() => {})
        return c.error(signal.reason ?? new DOMException('aborted', 'AbortError'))
      }
      const {done, value} = await reader.read()
      // Aborted or cancelled while that read was out: its chunk does not go.
      if (ended) return
      if (signal.aborted) {
        ended = true
        void reader.cancel(signal.reason).catch(() => {})
        return c.error(signal.reason ?? new DOMException('aborted', 'AbortError'))
      }
      if (done) c.close()
      else c.enqueue(value)
    },
    cancel: (why) => {
      ended = true
      stopWait?.()
      return reader.cancel(why)
    },
  })
}
