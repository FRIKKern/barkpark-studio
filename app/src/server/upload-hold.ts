// e2e only (STUDIO_E2E_HOOKS=1, POST /api/e2e-listen {action: 'upload-hold', name, ms}): the next
// upload of the file `name` stops on its way to Barkpark after its first chunk, for up to `ms`,
// so a spec can press Cancel while the studio server is still sending it on (upload-cancel.spec).
// Against a Barkpark on loopback 12 MB go in some 20 ms, and the card with its Cancel was gone
// before the click. The upstream request is open and cut off by the Cancel (a body Barkpark
// never finishes), as on a slower link; the hold ends early on that abort, and on its time.
// Off, or for any other file: nothing is held and the body is the relay's own stream.
// Vite can evaluate this module again in the same Node process while a hold is armed.
const key = Symbol.for('barkpark-studio.upload-holds')
const globals = globalThis as typeof globalThis & {[key]?: Map<string, number>}
const holds = globals[key] ??= new Map<string, number>()

const MAX_MS = 60_000

/** Arm (or with ms 0 / null, disarm) a hold for the next upload of the file `name`. */
export function setUploadHold(name: string, ms: number | null) {
  if (!ms || ms <= 0) return void holds.delete(name)
  holds.set(name, Math.min(ms, MAX_MS))
}

/**
 * How long to hold the upload whose multipart body starts `head` (0: not at all). A hold fires
 * once: it is taken here. Only with STUDIO_E2E_HOOKS=1.
 */
export function uploadHoldFor(head: Uint8Array): number {
  if (process.env.STUDIO_E2E_HOOKS !== '1' || !holds.size) return 0
  const text = new TextDecoder().decode(head.subarray(0, 4096))
  for (const [name, ms] of holds) {
    if (!text.includes(`filename="${name}"`)) continue
    holds.delete(name)
    return ms
  }
  return 0
}

/** `body` as it is, but after its first chunk it waits `ms`, or until `signal` aborts. */
export function heldBody(body: ReadableStream<Uint8Array>, ms: number, signal: AbortSignal): ReadableStream<Uint8Array> {
  if (ms <= 0) return body
  const reader = body.getReader()
  let chunks = 0
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      if (chunks++ === 1) await pause(ms, signal)
      const {done, value} = await reader.read()
      if (done) c.close()
      else c.enqueue(value)
    },
    cancel: (why) => reader.cancel(why),
  })
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((go) => {
    if (signal.aborted) return go()
    const done = () => (clearTimeout(timer), signal.removeEventListener('abort', done), go())
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done)
  })
