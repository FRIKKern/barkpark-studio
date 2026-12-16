import {test} from 'node:test'
import assert from 'node:assert/strict'
import {askMeEvery, ENTER_GRACE_MS, ENTER_POLL_MS, NOTE_MAX, noteToSend, pollEvery, POLL_MS, refusal, screenFor, type Accepted, type OwnRequest} from './access-request.ts'
import nb from '../i18n/nb/access.ts'

// task-cc6a6d85be054b17: each Barkpark answer maps to the request-access screen and its words.
const row = (over: Partial<OwnRequest> = {}): OwnRequest => ({id: 'r1', workspace: 'acme', status: 'pending', note: null, inserted_at: '2026-11-18T10:00:00Z', decided_at: null, ...over})
const ok = (requests: OwnRequest[], invitations: {id: string; workspace: string; role: string}[] = []) => ({kind: 'ok' as const, requests, invitations})

test('no request yet: the form; a 202 pending row: pending with its date and note, polled', () => {
  assert.deepEqual(screenFor(ok([])), {view: 'form'})
  const pending = screenFor(ok([row({note: 'Hi'})]))
  assert.deepEqual(pending, {view: 'pending', id: 'r1', sentAt: '2026-11-18T10:00:00Z', note: 'Hi'})
  assert.equal(pollEvery(pending), POLL_MS)
  assert.equal(pollEvery({view: 'form'}), false)
})

test('the newest request decides; a decline offers asking again; an approval lets in once', () => {
  const older = row({id: 'old', status: 'pending', inserted_at: '2026-11-01T00:00:00Z'})
  const denied = row({id: 'd', status: 'denied', inserted_at: '2026-11-17T00:00:00Z', decided_at: '2026-11-17T09:00:00Z'})
  assert.deepEqual(screenFor(ok([older, denied])), {view: 'denied', decidedAt: '2026-11-17T09:00:00Z'})
  assert.deepEqual(screenFor(ok([denied]), {askAgain: true}), {view: 'form', again: 'denied'})
  const approved = row({id: 'a', status: 'approved'})
  assert.deepEqual(screenFor(ok([approved])), {view: 'approved', id: 'a'})
  // Let in and still here a minute later: the seat has gone since, so the form again.
  assert.deepEqual(screenFor(ok([approved]), {entered: new Map([['a', 0]]), now: ENTER_GRACE_MS}), {view: 'form', again: 'removed'})
})

test('a pending invitation comes before the form; this sign-in cannot ask: the old words', () => {
  assert.equal(screenFor(ok([row()], [{id: 'i1', workspace: 'acme', role: 'member'}])).view, 'invited')
  assert.deepEqual(screenFor({kind: 'unavailable'}), {view: 'unavailable'})
  assert.deepEqual(screenFor({kind: 'error', answer: {status: 0}}), {view: 'failed'})
  assert.deepEqual(screenFor(undefined), {view: 'loading'})
})

test('each refusal has its words and its next step', () => {
  assert.deepEqual(refusal('ask', {status: 409, code: 'already_member'}), {then: 'refresh_me', words: {en: 'You already have access to this workspace. Opening it…'}})
  assert.deepEqual(refusal('ask', {status: 403, code: 'email_unconfirmed'}).words, {en: 'Confirm your email address before asking for access.'})
  assert.deepEqual(refusal('ask', {status: 409, code: 'too_many_pending', message: 'you have 20 pending requests; withdraw one first'}).words.vars, {count: 20})
  assert.deepEqual(refusal('ask', {status: 429, code: 'rate_limited', retryAfter: 720}).words, {en: "You've reached the limit for access requests. Try again in {minutes} min.", vars: {minutes: 12}})
  assert.equal(refusal('ask', {status: 429}).words.vars?.minutes, 12, 'no Retry-After: the hour shared by five asks')
  assert.deepEqual(refusal('ask', {status: 422, code: 'unprocessable', message: `note must be text of at most ${NOTE_MAX} characters`}).words, {en: 'The message can be at most {max} characters.', vars: {max: 500}})
  assert.equal(refusal('ask', {status: 422, code: 'unprocessable', message: 'workspace must be a workspace slug'}).words.en, "Access can't be requested at this address.")
  assert.deepEqual(refusal('ask', {status: 0}), {then: 'stay', words: {en: 'There was a problem submitting your request. Please try again.'}})
  assert.equal(refusal('ask', {status: 401}).then, 'refresh_me')
  assert.deepEqual(refusal('withdraw', {status: 404, code: 'not_found'}), {then: 'refetch', words: {en: 'This request was already decided or withdrawn.'}})
  assert.equal(refusal('accept', {status: 404}).then, 'refetch')
  assert.equal(refusal('accept', {status: 422}).then, 'stay')
  assert.equal(refusal('decline', {status: 500}).words.en, 'The invitation could not be answered. Try again.')
})

test('every refusal has its nb-NO words', () => {
  const answers = [{status: 401}, {status: 409, code: 'already_member'}, {status: 403, code: 'email_unconfirmed'}, {status: 409, code: 'too_many_pending'}, {status: 429}, {status: 422, message: 'note'}, {status: 422}, {status: 404}, {status: 0}]
  for (const action of ['ask', 'withdraw', 'accept', 'decline', 'load'] as const)
    for (const a of answers) {
      const {en} = refusal(action, a).words
      assert.ok(nb[en], `nb-NO for "${en}"`)
    }
})

test('the note goes trimmed, and an empty one not at all', () => {
  assert.equal(noteToSend('  hello \n'), 'hello')
  assert.equal(noteToSend('   '), undefined)
})

// task-71ae1b699e9e448d: forgetToken clears the cached who-am-I on one server only. On
// another, the next whoAmI may still say no_seat for up to a minute, so the screen keeps
// opening and asks again until the grace ends, then settles. A small run of the screen:
// each tick it asks who is signed in while it asks to, and the gate lets in once seated.
const run = (view: Parameters<typeof screenFor>[0], seatedAt: number, accepted?: Accepted) => {
  const entered = new Map<string, number>()
  const seen: string[] = []
  for (let now = 0; now <= 2 * ENTER_GRACE_MS; now += 1_000) {
    const screen = screenFor(view, {entered, accepted, now})
    seen.push(screen.view === 'form' ? `form:${screen.again ?? ''}` : screen.view)
    if (screen.view === 'approved' && !entered.has(screen.id)) entered.set(screen.id, now)
    const every = askMeEvery(screen)
    if (every === false) return {inAt: undefined, seen, settled: screen}
    if (now % every === 0 && now >= seatedAt) return {inAt: now, seen, settled: screen}
  }
  throw new Error('still asking after twice the grace: polls for ever')
}

test('approved, whoAmI cached no_seat for 45 s on another server: opens without a reload, never shows removed first', () => {
  const r = run(ok([row({id: 'a', status: 'approved'})]), 45_000)
  assert.ok(r.inAt !== undefined && r.inAt < ENTER_GRACE_MS, `let in at ${r.inAt}`)
  assert.ok(!r.seen.includes('form:removed'), 'no "removed" while the cache may still be stale')
  assert.ok(r.inAt - 45_000 <= ENTER_POLL_MS, 'asked again within one poll of the seat showing')
})

test('approved, no seat past the grace: settles on removed and stops asking', () => {
  const approved = ok([row({id: 'a', status: 'approved'})])
  const r = run(approved, Infinity)
  assert.equal(r.inAt, undefined)
  assert.deepEqual(r.settled, {view: 'form', again: 'removed'})
  assert.equal(r.seen.indexOf('form:removed'), ENTER_GRACE_MS / 1_000, 'removed only once the minute is up')
  assert.deepEqual(screenFor(approved, {entered: new Map([['a', 0]]), now: ENTER_GRACE_MS - 1}), {view: 'approved', id: 'a'})
})

test('invitation accepted, whoAmI cached no_seat for 50 s: opens without a reload, no form flash; past the grace the form', () => {
  // After Accept the invitation is gone and no request is left: the rows alone say "form".
  const none = ok([])
  const r = run(none, 50_000, {at: 0, requests: new Set()})
  assert.ok(r.inAt !== undefined && r.inAt < ENTER_GRACE_MS, `let in at ${r.inAt}`)
  assert.ok(r.seen.every((v) => v === 'opening'), `only "opening" shown: ${[...new Set(r.seen)]}`)
  const stuck = run(none, Infinity, {at: 0, requests: new Set()})
  assert.equal(stuck.inAt, undefined)
  assert.deepEqual(stuck.settled, {view: 'form'})
  assert.equal(askMeEvery({view: 'pending', id: 'r', sentAt: '', note: null}), false, 'a pending request polls rows, not who-am-I')
})

test('Accept settled past the minute: the plain form, never an older request (no second grace)', () => {
  const oldApproved = row({id: 'oa', status: 'approved', inserted_at: '2026-10-01T00:00:00Z'})
  const oldDenied = row({id: 'od', status: 'denied', inserted_at: '2026-10-02T00:00:00Z', decided_at: '2026-10-03T00:00:00Z'})
  const oldPending = row({id: 'op', status: 'pending', inserted_at: '2026-10-04T00:00:00Z'})
  for (const old of [oldApproved, oldDenied, oldPending]) {
    const accepted = {at: 0, requests: new Set([old.id])}
    const r = run(ok([old]), Infinity, accepted)
    assert.equal(r.inAt, undefined)
    assert.deepEqual(r.settled, {view: 'form'}, `after Accept, ${old.status} from before does not decide`)
    assert.equal(r.seen.indexOf('form:'), ENTER_GRACE_MS / 1_000, `opening for exactly the minute, not two (${old.status})`)
  }
  // Asked again after the form: the new request decides as ever.
  const fresh = row({id: 'new', status: 'pending', inserted_at: '2026-12-01T00:00:00Z'})
  assert.equal(screenFor(ok([oldApproved, fresh]), {accepted: {at: 0, requests: new Set(['oa'])}, now: 2 * ENTER_GRACE_MS}).view, 'pending')
})

test('a failed read of the rows while opening keeps opening and asking who-am-I; after the minute, failed', () => {
  const error = {kind: 'error' as const, answer: {status: 503}}
  const approvedThen = screenFor(error, {entered: new Map([['a', 0]]), now: 30_000})
  assert.deepEqual(approvedThen, {view: 'approved', id: 'a'})
  assert.equal(askMeEvery(approvedThen), ENTER_POLL_MS)
  const acceptedThen = screenFor(error, {accepted: {at: 0, requests: new Set()}, now: 30_000})
  assert.deepEqual(acceptedThen, {view: 'opening'})
  assert.equal(askMeEvery(acceptedThen), ENTER_POLL_MS)
  assert.deepEqual(screenFor(error, {entered: new Map([['a', 0]]), accepted: {at: 0, requests: new Set()}, now: ENTER_GRACE_MS}), {view: 'failed'})
  assert.deepEqual(screenFor(error), {view: 'failed'})
})
