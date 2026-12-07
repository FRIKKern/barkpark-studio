import type {QueryClient} from '@tanstack/react-query'
import {previewTitle, schemaOf, schemasQuery, type Doc, type Schema} from './data'
import {publish} from './edits'
import {cancelSchedule, pauseSchedule, resumeSchedule, schedulePublish, type Schedule} from './schedules'
import {rescheduleSteps} from './schedule-read'
import {t as tt} from './i18n'
import {toast} from '../components/Toasts'

// J40, Sanity's scheduled-draft actions, from the document's menu and the Releases tool's
// Scheduled drafts rows alike.

const titleOf = (qc: QueryClient, doc: Doc) => previewTitle(doc, schemaOf(qc.getQueryData<Schema[]>(schemasQuery.queryKey) ?? [], doc._type), tt)
const refresh = (qc: QueryClient, doc: Doc) => Promise.all([qc.invalidateQueries({queryKey: ['schedule', doc._publishedId]}), qc.invalidateQueries({queryKey: ['schedules']})])

/** "Publish now": published at once, the schedule dropped. */
export async function publishScheduledNow(qc: QueryClient, doc: Doc, schedule: Schedule) {
  // The schedule goes first (a refusal says why, and nothing is published), then the
  // draft is published; a failed publish puts the schedule back at its time.
  await cancelSchedule({data: {scheduleId: schedule._id}})
  try {
    await publish(qc, doc)
  } catch (e) {
    if (new Date(schedule.publishAt).getTime() > Date.now()) await schedulePublish({data: {id: doc._publishedId, type: doc._type, publishAt: schedule.publishAt}}).catch(() => {})
    throw e
  } finally {
    await refresh(qc, doc)
  }
  toast({tone: 'positive', title: tt('The scheduled draft document {title} has been published.', {title: titleOf(qc, doc)})})
}

/** "Delete schedule": the draft stays as it is. */
export async function deleteSchedule(qc: QueryClient, doc: Doc, schedule: Schedule) {
  await cancelSchedule({data: {scheduleId: schedule._id}})
  toast({tone: 'positive', title: tt('The scheduled draft document {title} has been deleted.', {title: titleOf(qc, doc)})})
  await refresh(qc, doc)
}

/** "Delete schedule" for a schedule whose document no longer exists: no title to name, keyed by its id. */
export async function deleteOrphanSchedule(qc: QueryClient, schedule: Schedule) {
  await cancelSchedule({data: {scheduleId: schedule._id}})
  toast({tone: 'positive', title: tt('The schedule has been deleted.')})
  await Promise.all([qc.invalidateQueries({queryKey: ['schedule', schedule.documentId]}), qc.invalidateQueries({queryKey: ['schedules']})])
}

/**
 * "Edit schedule": the same schedule at a new time (rescheduleSteps). If the new time is
 * refused after an active one was paused, it is put back at its own time when that is
 * still ahead, so a failed edit does not leave it paused.
 */
export async function editSchedule(qc: QueryClient, doc: Doc, schedule: Schedule, publishAt: string) {
  const steps = rescheduleSteps(schedule.status)
  if (!steps) throw new Error(tt('Could not change the schedule'))
  let paused = false
  try {
    for (const step of steps) {
      if (step === 'pause') {
        // A Barkpark without pause cannot resume either: nothing was changed.
        if (!(await pauseSchedule({data: {scheduleId: schedule._id}})).paused) throw new Error(tt('Could not change the schedule'))
        paused = true
      } else {
        await resumeSchedule({data: {scheduleId: schedule._id, publishAt}}).catch(async (e: unknown) => {
          if (paused && new Date(schedule.publishAt).getTime() > Date.now()) await resumeSchedule({data: {scheduleId: schedule._id, publishAt: schedule.publishAt}}).catch(() => {})
          throw e
        })
      }
    }
  } finally {
    await refresh(qc, doc)
  }
  toast({tone: 'positive', title: tt('Scheduled draft successfully')})
}
