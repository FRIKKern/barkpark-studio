/**
 * The document menu (the footer's "…") in Drafts, in order, as Sanity's defaults: Schedule
 * publish, Duplicate, the schedule's own actions, Unpublish, Discard changes, then Delete
 * (the studio's and the schema's plugin actions go before Delete). Each item says whether it
 * is disabled and why; the pane renders this list.
 */
export type FooterActionId = 'schedule' | 'duplicate' | 'duplicateGroup' | 'publishNow' | 'editSchedule' | 'deleteSchedule' | 'unpublish' | 'discardChanges' | 'delete'
export type FooterAction = {id: FooterActionId; disabled: boolean; reason?: string}

type Doc = {_draft: boolean; _hasPublished?: boolean}
/** What this person may do, and the role's reason when they may not (lib/session.ts). */
export type FooterPerms = {canWrite: boolean; canPublish: boolean; canDelete: boolean; editReason?: string; publishReason?: string; createReason?: string; unpublishReason?: string; deleteReason?: string}
/** `single`: a singleton (B13). `schedule`: undefined while none is set. `blocked`: validation errors.
 *  `unsaved`: a new document still only in this tab, with nothing stored to duplicate or delete. */
export type FooterFlags = {unsaved?: boolean; single: boolean; copyable: boolean; deletable: boolean; duplicateGroup: boolean; schedulable: boolean; schedule?: {paused: boolean}; blocked: number}

export function footerActions(doc: Doc, perms: FooterPerms, flags: FooterFlags, t: (en: string) => string): FooterAction[] {
  const {canWrite, canPublish, editReason, publishReason, createReason} = perms
  const {single, schedule, blocked} = flags
  // An unknown `_hasPublished` (still reading) counts as published, as Discard's check.
  const published = doc._hasPublished !== false
  const out: FooterAction[] = []
  if (!single && flags.schedulable && (!schedule || schedule.paused) && doc._draft)
    out.push({id: 'schedule', disabled: !canWrite || !!publishReason || blocked > 0, reason: publishReason ?? (blocked > 0 ? t('Cannot Schedule Draft due to validation errors in the current draft.') : undefined)})
  // Sanity's Duplicate and Delete stay in the menu, disabled, until the document is stored.
  const copy = flags.unsaved ? {disabled: true, reason: t('This document doesn\'t yet exist so there\'s nothing to duplicate')} : {disabled: !canWrite, reason: createReason}
  if (flags.copyable) out.push({id: 'duplicate', ...copy})
  if (flags.copyable && flags.duplicateGroup) out.push({id: 'duplicateGroup', ...copy})
  if (schedule) out.push({id: 'publishNow', disabled: !canPublish, reason: publishReason})
  if (schedule && !schedule.paused) out.push({id: 'editSchedule', disabled: !canWrite, reason: editReason})
  if (schedule) out.push({id: 'deleteSchedule', disabled: !canWrite, reason: editReason})
  // Sanity's Unpublish: there, disabled with a reason, until there is a published version. A singleton is never unpublished.
  if (!single) out.push(published ? {id: 'unpublish', disabled: !canPublish, reason: perms.unpublishReason} : {id: 'unpublish', disabled: true, reason: t('This document is not published')})
  // Sanity's Discard changes: there whenever a draft is, disabled with a reason until a published version exists to fall back to.
  if (doc._draft && !flags.unsaved) out.push(published ? {id: 'discardChanges', disabled: !canWrite, reason: editReason} : {id: 'discardChanges', disabled: true, reason: t('This document is not published')})
  if (flags.deletable) out.push(flags.unsaved ? {id: 'delete', disabled: true, reason: t('This document doesn\'t yet exist or is already deleted')} : {id: 'delete', disabled: !perms.canDelete, reason: perms.deleteReason})
  return out
}
