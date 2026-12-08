// e2e only (STUDIO_E2E_HOOKS=1, POST /api/e2e-listen {action: 'write-fault', …}): the save path
// meets a fault, for writes that name one document, so a spec can watch the studio through it
// (the save fault sweep, task-2f360f9920e578b1). Other documents' writes are untouched.
//   '500'   Barkpark answers 500 until `ms` from now;
//   'hang'  each write waits `ms` before it goes;
//   '412'   the next `count` writes are refused as a stale revision;
//   'reset' the next `count` writes land, and their answer is lost (a reset mid-request);
//   '413'   the next `count` writes are refused as too large.
export type WriteFault = {kind: '500' | 'hang' | '412' | 'reset' | '413'; until?: number; ms?: number; left?: number}
// Vite can evaluate this module again in the same Node process while a fault is armed.
const key = Symbol.for('barkpark-studio.write-faults')
const globals = globalThis as typeof globalThis & {[key]?: Map<string, WriteFault>}
const faults = globals[key] ??= new Map<string, WriteFault>()

export function setWriteFault(id: string, f: {kind: WriteFault['kind']; ms?: number; count?: number} | null) {
  if (!f) return void faults.delete(id)
  faults.set(id, {kind: f.kind, until: f.kind === '500' ? Date.now() + (f.ms ?? 0) : undefined, ms: f.ms, left: f.count ?? 1})
}

const draftId = (id: string) => id.startsWith('drafts.') ? id : `drafts.${id}`

/** On Barkpark's draft-first endpoint, a bare ID can write the same draft as an explicit draft ID. */
export function writeFaultFor(ids: string[], {draftFirst = false} = {}): WriteFault | null {
  if (process.env.STUDIO_E2E_HOOKS !== '1' || !faults.size) return null
  const named = new Set(draftFirst ? ids.map(draftId) : ids)
  for (const [id, f] of faults) {
    if (!named.has(draftFirst ? draftId(id) : id)) continue
    if (f.kind === 'hang') return f
    if (f.kind === '500' ? Date.now() >= f.until! : (f.left ?? 0) <= 0) {
      faults.delete(id)
      continue
    }
    if (f.kind !== '500') f.left = (f.left ?? 1) - 1
    return f
  }
  return null
}

export function writeRefusal(fault: WriteFault | null) {
  switch (fault?.kind) {
    case '500': return {status: 500, body: {error: {code: 'internal_error', message: 'Internal Server Error'}}}
    case '412': return {status: 412, body: {error: {code: 'precondition_failed', message: 'document revision mismatch'}}}
    case '413': return {status: 413, body: {error: {code: 'payload_too_large', message: 'The request body is larger than the limit'}}}
  }
}
