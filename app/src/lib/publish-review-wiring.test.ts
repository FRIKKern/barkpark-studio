// I6014 review findings 1, 3 and 4, as wired: every way to publish or schedule from a document
// (the footer's Publish and Ctrl+Alt+P, Schedule publish, a scheduled draft's Publish now) and the
// Releases tool's Publish now opens the same review, offered only once the exact revision Barkpark
// reviewed passes the publish's checks (bulk-publish.ts checkedReview, on opening and on every
// fresh review after a refusal), and sends only its confirmed approval. The behaviour itself:
// bulk-publish.test.ts (checkedReview) and tests/schedule-review.vitest.ts (the actions, Releases).
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const src = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8')
const pane = src('../components/DocumentPane.tsx')
const releases = src('../components/Releases.tsx')
const actions = src('./schedule-actions.ts')

test('the document footer: Publish, Schedule publish and Publish now each open the checked review, on opening and after a refusal', () => {
  assert.match(pane, /const checked = \(\) => checkedReview\(qc, doc, user, documentJudge\(qc, tt\), tt\)/)
  assert.match(pane, /prepare=\{checked\}\n\s+refresh=\{checked\}/)
  // Schedule publish: the time is picked, then the review; only a paused schedule resumes on its own consent.
  assert.match(pane, /await askReview\(\{kind: 'schedule', publishAt\}\)/)
  assert.match(pane, /if \(reviewing\.kind === 'schedule'\) return scheduleReviewed\(qc, doc, review, reviewing\.publishAt\)/)
  // Publish now: the review, never Sanity's bare "Are you sure?".
  assert.match(pane, /publishNow: \{icon: <PublishIcon \/>, label: t\('Publish now'\), run: \(\) => void askReview\(\{kind: 'publishNow'\}\)/)
  assert.match(pane, /publishScheduledNow\(qc, doc, schedule, review\)/)
  assert.doesNotMatch(pane, /run=\{\(\) => publishScheduledNow/)
  assert.doesNotMatch(pane, /\bschedulePublish\(/)
})

test('the Releases tool’s Publish now: the same permission gate as the footer, and the same checked review', () => {
  assert.match(releases, /const \{canPublish, publishReason\} = useCanWrite\(\)/)
  assert.match(releases, /disabled=\{!canPublish\} title=\{publishReason\}/)
  assert.match(releases, /asking === 'publish' && doc && canPublish && \(\n\s+<PublishReviewDialog/)
  assert.match(releases, /const checked = \(draft: Doc\) => checkedReview\(qc, draft, user, documentJudge\(qc, tt\), tt\)/)
  assert.match(releases, /prepare=\{\(\) => checked\(doc as Doc\)\}\n\s+refresh=\{\(\) => checked\(doc as Doc\)\}/)
  assert.match(releases, /confirm=\{\(review\) => publishScheduledNow\(qc, doc as Doc, schedule, review\)\}/)
})

test('Publish now drops the schedule only after Barkpark has taken the confirmed publish, and never re-creates one', () => {
  const now = actions.slice(actions.indexOf('export async function publishScheduledNow'), actions.indexOf('export async function scheduleReviewed'))
  assert.ok(now.indexOf('await publishReviewed(qc, review)') > 0)
  assert.ok(now.indexOf('cancelSchedule(') > now.indexOf('await publishReviewed(qc, review)'))
  assert.doesNotMatch(now, /schedulePublish\(/)
})

test('R2: Ctrl+Alt+P never replaces an open review; a schedule forwards only an explicit confirm; the dataset goes back with the review', () => {
  assert.match(pane, /useReviewShortcut\(askPublish, reviewing !== null, canPublish,/)
  assert.match(pane, /if \(checkingRules\.current \|\| reviewing\) return/)
  const sched = src('./schedules.ts')
  assert.match(sched, /publishApproval: confirmedApproval\(d\)/)
  assert.match(sched, /publishApproval: confirmedApproval\(data\)/)
  assert.doesNotMatch(sched, /confirm: true\}\)/)
  const edits = src('./edits.ts')
  assert.match(edits, /dataset: dataset\(\)\}\), dataset: dataset\(\)\}/)
  assert.match(edits, /return reviewFromServer\(await requestPublishReview/)
})
