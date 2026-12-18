import type {QueryClient} from '@tanstack/react-query'
import {previewTitle, schemaOf, schemasQuery, type Doc, type Schema} from './data'
import {publishReviewed} from './edits'
import type {PublishReview} from './publish-review'
import {cancelSchedule, pauseSchedule, resumeSchedule, schedulePublish, type Schedule} from './schedules'
import {rescheduleSteps} from './schedule-read'
import {t as tt} from './i18n'
import {toast} from '../components/Toasts'

// J40, Sanity's scheduled-draft actions, from the document's menu and the Releases tool's
// Scheduled drafts rows alike.

const titleOf = (qc: QueryClient, doc: Doc) => previewTitle(doc, schemaOf(qc.getQueryData<Schema[]>(schemasQuery.queryKey) ?? [], doc._type), tt)
const refresh = (qc: QueryClient, doc: Doc) => Promise.all([qc.invalidateQueries({queryKey: ['schedule', doc._publishedId]}), qc.invalidateQueries({queryKey: ['schedules']})])

/**
 * "Publish now" (I6014): exactly the confirmed review is published at once, then the schedule
 * dropped. Nothing touches the schedule before Barkpark has taken the confirmed publish: a
 * refusal (a stale review, 428, a rule) leaves it as it was, at its time, with its own
 * consent. A schedule that could not be dropped after the publish is said (its job will
 * find nothing to publish).
 */
export async function publishScheduledNow(qc: QueryClient, doc: Doc, schedule: Schedule, review: PublishReview) {
  try {
    await publishReviewed(qc, review)
    await cancelSchedule({data: {scheduleId: schedule._id}}).catch((e: Error) => toast({tone: 'critical', title: tt('Published, but the schedule could not be deleted'), description: e.message}))
  } finally {
    await refresh(qc, doc)
  }
  toast({tone: 'positive', title: tt('The scheduled draft document {title} has been published.', {title: titleOf(qc, doc)})})
}

/** "Schedule publish" (I6014): exactly the confirmed review, at `publishAt`; Barkpark checks it again when it runs. */
export async function scheduleReviewed(qc: QueryClient, doc: Doc, review: PublishReview, publishAt: string) {
  try {
    await schedulePublish({data: {id: review.id, type: review.type, publishAt, publishApproval: {review: review.review, confirm: true}}})
  } finally {
    await refresh(qc, doc)
  }
  toast({tone: 'positive', title: tt('Scheduled draft successfully')})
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
