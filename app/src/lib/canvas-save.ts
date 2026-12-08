// A Freeform canvas (the body) saves on its own batches; the document's footer says how both
// stand. What the canvas says, in order: refused (its reason), offline (a batch held until the
// network is back), stalled (a batch on its way longer than STALL_MS), recovering (back online,
// the held batch going again). The footer shows the canvas's word only while the form's own
// saves are fine (saved or saving): a form error, a lost session, a refusal or the form's own
// stall says more and wins.

import type {LocalizedMessage} from './localized-message.ts'

/** How one save stands (lib/edits.ts SaveState). */
export type SnapLike = {state: string; error?: LocalizedMessage}
/** A canvas batch on its way: slow, or the first resend after the network came back. */
export type CanvasSlow = 'stalled' | 'recovering'

const OFFLINE = {state: 'offline'} as const
const STALLED = {state: 'stalled'} as const
const RECOVERING = {state: 'recovering'} as const

/**
 * The canvas's word for the footer, from what its canvases reported (one document may hold
 * more than one). The same object for the same input, so a store's snapshot stays stable.
 */
export function canvasSnap(refused: SnapLike | undefined, offline: boolean, slow: Iterable<CanvasSlow>): SnapLike | undefined {
  if (refused) return refused
  if (offline) return OFFLINE
  const all = [...slow]
  return all.includes('stalled') ? STALLED : all.includes('recovering') ? RECOVERING : undefined
}

/** The footer's state: the form's own, unless it is fine and the canvas has something to say. */
export function footerSnap<T extends SnapLike>(own: T, canvas: SnapLike | undefined): T | SnapLike {
  return canvas && (own.state === 'saved' || own.state === 'saving') ? canvas : own
}
