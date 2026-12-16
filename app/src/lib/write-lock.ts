// Whether the controls a document pane draws outside its form (the Translations menu's Set
// document language, the studio config's footer actions) may write, and why not. The form is
// locked by lib/form-lock.ts; these controls sit outside its fieldset, so they ask here: the
// seat first (useCanWrite), then the schedule (J40: a scheduled draft is locked until Pause to
// edit). A write refused all the same (lib/doc-lock.ts, the lock came after the click) says so,
// and never says it was made.

/** The English text (translated by the caller's `t`) of why a scheduled draft refuses a write. */
export const SCHEDULED_REASON = 'This document is scheduled to be published. Pause to edit to change it.'

/** Refused by a lock the caller has no reason for in hand. */
export const LOCKED_REASON = 'The document is read-only here.'

export type WriteLock = {canWrite: boolean; reason?: string}

/** The seat's answer (`canWrite`, `editReason`), then the schedule's (`scheduled`, with `t` to say it). */
export function paneWriteLock({canWrite, editReason, scheduled}: {canWrite: boolean; editReason?: string; scheduled: boolean}, t: (en: string) => string): WriteLock {
  if (!canWrite) return {canWrite: false, reason: editReason}
  if (scheduled) return {canWrite: false, reason: t(SCHEDULED_REASON)}
  return {canWrite: true}
}

export type WriteToast = {tone: 'default' | 'caution'; title: string; description?: string}

/**
 * The toast after a control's write: `made` when the write went ahead (its result is not
 * false). Refused while the document is locked (`locked`), the reason, never `made`. Refused
 * otherwise (a field read-only for this person: the pane names it itself), nothing.
 */
export function afterWrite(result: unknown, made: string, {locked, reason}: {locked: boolean; reason?: string}, t: (en: string) => string): WriteToast | undefined {
  if (result !== false) return {tone: 'default', title: made}
  if (!locked) return undefined
  return {tone: 'caution', title: t('Nothing was changed'), description: reason ?? t(LOCKED_REASON)}
}
