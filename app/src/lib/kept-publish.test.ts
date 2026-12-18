// I6014 review finding P2 (Barkpark Core #37156, publish approval): no studio door forwards a
// publish without its confirmed review, outside Barkpark's atomic create + publish of a new
// document; and the studio's own kept types (comments, tasks, translation metadata, shared
// Vision queries) publish with Barkpark's review of exactly what is stored, confirmed by the
// studio's server, never bare.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {APPROVAL_REQUIRED, KEPT_TYPES, atomicBirth, publishRefusal, sendKept, type KeptIo} from './kept-publish.ts'
import {COMMENT_TYPE} from './comment-threads.ts'
import {TASK_TYPE} from './task-activity.ts'
import {METADATA_TYPE, linkMutations, seedMutations, unlinkMutations, type Metadata} from './translation-group.ts'

type Json = string | number | boolean | null | Json[] | {[k: string]: Json}
const ok = {review: 'signed', confirm: true}

test('the kept types are exactly the studio’s own modules’ types', () => {
  const vision = readFileSync(new URL('./vision-shared.ts', import.meta.url), 'utf8').match(/export const SHARED_TYPE = '([^']+)'/)![1]!
  assert.deepEqual([...KEPT_TYPES].sort(), [COMMENT_TYPE, TASK_TYPE, METADATA_TYPE, vision].sort())
})

test('the generic proxy refuses a publish without a confirmed review: 428, as Barkpark would', () => {
  const refused = {status: 428, body: APPROVAL_REQUIRED}
  for (const mutations of [
    [{publish: {id: 'post-1', type: 'post'}}],
    [{patch: {id: 'post-1', type: 'post', set: {title: 'x'}}}, {publish: {id: 'post-1', type: 'post'}}],
    [{publish: {id: 'post-1', type: 'post', publishApproval: {review: 'signed', confirm: false}}}],
    [{publish: {id: 'post-1', type: 'post', publishApproval: {review: 'signed'}}}],
    [{publish: {id: 'post-1', type: 'post', publishApproval: {review: '', confirm: true}}}],
    [{publish: {id: 'post-1', type: 'post', publishApproval: null}}],
    // Not Barkpark's atomic birth: a third mutation, a createIfNotExists, a replace, another document's publish.
    [{create: {_id: 'post-1', _type: 'post'}}, {publish: {id: 'post-1', type: 'post'}}, {patch: {id: 'x', type: 'post', set: {}}}],
    [{createIfNotExists: {_id: 'post-1', _type: 'post'}}, {publish: {id: 'post-1', type: 'post'}}],
    [{createOrReplace: {_id: 'post-1', _type: 'post'}}, {publish: {id: 'post-1', type: 'post'}}],
    [{create: {_id: 'post-1', _type: 'post'}}, {publish: {id: 'post-2', type: 'post'}}],
    [{create: {_id: 'post-1', _type: 'post'}}, {publish: {id: 'post-1', type: 'page'}}],
    [{publish: {id: 'post-1', type: 'post'}}, {create: {_id: 'post-1', _type: 'post'}}],
    [{delete: {id: 'post-1', type: 'post'}}, {create: {_id: 'post-1', _type: 'post'}}, {publish: {id: 'post-1', type: 'post'}}],
    // A kept type's bare publish is refused too where no server confirms it (the /api/mutate route).
    [{patch: {id: 'c1', type: COMMENT_TYPE, set: {}}}, {publish: {id: 'c1', type: COMMENT_TYPE}}],
  ])
    assert.deepEqual(publishRefusal(mutations), refused, JSON.stringify(mutations))
})

test('R6 P1: an editor’s document never goes as a bare create + publish, nor as a direct publish, on either door', () => {
  const refused = {status: 428, body: APPROVAL_REQUIRED}
  for (const mutations of [
    // An older Barkpark takes a create over an id that is published only, then the bare publish replaces it unreviewed.
    [{create: {_id: 'post-1', _type: 'post', title: 'Ny'}}, {publish: {id: 'post-1', type: 'post'}}],
    [{create: {_id: 'drafts.post-1', _type: 'post'}}, {publish: {id: 'post-1', type: 'post'}}],
    // Barkpark's direct publish: the document lands published in one write, no approval possible.
    [{createOrReplace: {_id: 'post-1', _type: 'post', title: 'x'}, publish: true}],
    [{patch: {id: 'a', type: 'post', set: {}}}, {createOrReplace: {_id: 'post-1', _type: 'post'}, publish: true}],
    [{createOrReplace: {_id: 'post-1', _type: 'post'}, publish: 'true'}],
    [{createOrReplace: {_id: 'post-1', _type: 'post'}, publish: 1}],
    [{createOrReplace: {_id: 'post-1', _type: 'post'}, publish: null}],
    // R7 P2: an object beside the document, even one shaped like a confirmed approval, is a direct publish.
    [{createOrReplace: {_id: 'post-1', _type: 'post'}, publish: {id: 'post-1', type: 'post', publishApproval: {review: 'signed', confirm: true}}}],
    [{createOrReplace: {_id: 'post-1', _type: 'post'}, publish: {}}],
    [{createOrReplace: {_id: 'post-1', _type: 'post'}, publish: []}],
    [{createOrReplace: {_id: 'post-1', _type: 'post'}, publish: undefined}],
    [{createOrReplace: {_id: 'post-1', _type: 'post'}, publish: 0}],
    [{createOrReplace: {_id: 'post-1', _type: 'post'}, publish: ''}],
    [{create: {_id: 'post-1', _type: 'post'}, publish: {id: 'post-1', type: 'post', publishApproval: {review: 'signed', confirm: true}}}],
    [{createOrReplace: {_id: 'c1', _type: COMMENT_TYPE}, publish: {id: 'c1', type: COMMENT_TYPE, publishApproval: {review: 'signed', confirm: true}}}],
    // Not for a kept type either: the kept modules never send it, and it carries no review.
    [{createOrReplace: {_id: 'c1', _type: COMMENT_TYPE}, publish: true}],
  ]) {
    // /api/mutate (no kept) and edits.ts mutate (sendKept: kept).
    assert.deepEqual(publishRefusal(mutations), refused, JSON.stringify(mutations))
    assert.deepEqual(publishRefusal(mutations, {kept: true}), refused, JSON.stringify(mutations))
  }
  // The kept types' atomic birth still goes, on both doors; a createOrReplace that does not publish is a write.
  for (const type of KEPT_TYPES) {
    const birth = [{create: {_id: 'k1', _type: type}}, {publish: {id: 'k1', type}}]
    assert.equal(atomicBirth(birth), true, type)
    assert.equal(publishRefusal(birth), null, type)
    assert.equal(publishRefusal(birth, {kept: true}), null, type)
  }
  assert.equal(publishRefusal([{createOrReplace: {_id: 'post-1', _type: 'post'}}]), null)
  assert.equal(publishRefusal([{createOrReplace: {_id: 'post-1', _type: 'post'}, publish: false}]), null)
  // A confirmed publish mutation (`publish` alone in its object) still goes.
  assert.equal(publishRefusal([{publish: {id: 'post-1', type: 'post', publishApproval: {review: 'signed', confirm: true}}}]), null)
})

test('R6 P1: both doors refuse before anything reaches Barkpark', async () => {
  for (const m of [
    [{create: {_id: 'post-1', _type: 'post'}}, {publish: {id: 'post-1', type: 'post'}}],
    [{createOrReplace: {_id: 'post-1', _type: 'post'}, publish: true}],
  ] as Json[][]) {
    const {io, calls} = barkpark()
    const res = await sendKept(m, io)
    assert.equal(res.status, 428)
    assert.deepEqual(await res.json(), APPROVAL_REQUIRED)
    assert.deepEqual(calls, [])
  }
})

test('the generic proxy lets through what Barkpark takes: a confirmed review, the atomic birth, no publish at all', () => {
  for (const mutations of [
    [],
    [{patch: {id: 'post-1', type: 'post', set: {title: 'x'}}}],
    [{unpublish: {id: 'post-1', type: 'post'}}],
    [{delete: {id: 'post-1', type: 'post'}}],
    [{publish: {id: 'post-1', type: 'post', publishApproval: ok}}],
    [{create: {_id: 'c1', _type: COMMENT_TYPE, message: 'hei'}}, {publish: {id: 'c1', type: COMMENT_TYPE}}],
  ])
    assert.equal(publishRefusal(mutations), null, JSON.stringify(mutations))
  assert.equal(atomicBirth([{create: {_id: 'drafts.c', _type: COMMENT_TYPE}}, {publish: {id: 'c', type: COMMENT_TYPE}}]), true)
  assert.equal(atomicBirth([{create: {_id: 'c', _type: COMMENT_TYPE}, extra: 1}, {publish: {id: 'c', type: COMMENT_TYPE}}]), false)
  assert.equal(atomicBirth([{create: {_id: 'p', _type: 'post'}}, {publish: {id: 'p', type: 'post'}}]), false)
  // A kept type's bare publish may go only where sendKept confirms it.
  assert.equal(publishRefusal([{patch: {id: 'c1', type: COMMENT_TYPE, set: {}}}, {publish: {id: 'c1', type: COMMENT_TYPE}}], {kept: true}), null)
  assert.deepEqual(publishRefusal([{publish: {id: 'post-1', type: 'post'}}], {kept: true})?.status, 428)
})

test('the /api/mutate route and edits.ts mutate check before anything is sent', () => {
  const route = readFileSync(new URL('../routes/api/mutate.ts', import.meta.url), 'utf8')
  const refuse = route.indexOf('const unreviewed = publishRefusal(mutations)')
  assert.ok(refuse > 0, 'the route asks publishRefusal')
  assert.match(route, /if \(unreviewed\) return Response\.json\(unreviewed\.body, \{status: unreviewed\.status\}\)/)
  assert.ok(refuse < route.indexOf('await proxy('), 'before the proxy')
  const edits = readFileSync(new URL('./edits.ts', import.meta.url), 'utf8')
  assert.match(edits, /const res = await sendKept\(data\.mutations, \{/)
  // Each kept type's module writes through sendKept, never straight to /data/mutate with a publish in it.
  for (const f of ['./comments.ts', './tasks.ts', './vision-shared.ts']) assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), /sendKept\(mutations, \{/, f)
})

/** A Barkpark stub: what each call got, answered as Core #37156 answers. */
function barkpark(over: {review?: (b: {id: string; type: string; create?: Json}) => Response | undefined; send?: (m: Json[]) => Response | undefined} = {}) {
  const calls: (['send', Json[]] | ['review', {id: string; type: string; create?: Json}])[] = []
  let n = 0
  const io: KeptIo = {
    send: async (m) => {
      calls.push(['send', m])
      return over.send?.(m) ?? Response.json({transactionId: `t${++n}`, results: m.map((x) => ({id: Object.values(x as Record<string, {id?: string; _id?: string}>)[0]!.id ?? Object.values(x as Record<string, {_id?: string}>)[0]!._id, operation: Object.keys(x as object)[0]}))})
    },
    review: async (b) => {
      calls.push(['review', b])
      return over.review?.(b) ?? Response.json({id: b.id, type: b.type, review: `signed:${b.id}:${b.create ? 'create' : 'stored'}`})
    },
  }
  return {io, calls}
}
const approved = (id: string, type: string, how: 'create' | 'stored') => ({publish: {id, type, publishApproval: {review: `signed:${id}:${how}`, confirm: true}}})

test('sendKept: an unreviewed publish of an editor’s document is answered 428 and nothing reaches Barkpark', async () => {
  const {io, calls} = barkpark()
  const res = await sendKept([{patch: {id: 'post-1', type: 'post', set: {}}}, {publish: {id: 'post-1', type: 'post'}}], io)
  assert.equal(res.status, 428)
  assert.deepEqual(await res.json(), APPROVAL_REQUIRED)
  assert.deepEqual(calls, [])
})

test('sendKept: no publish, a confirmed one, or Barkpark’s atomic birth go as they are, in one request', async () => {
  for (const m of [
    [{patch: {id: 'post-1', type: 'post', set: {a: 1}}}],
    [approved('post-1', 'post', 'stored')],
    [{create: {_id: 'c1', _type: COMMENT_TYPE, message: 'hei'}}, {publish: {id: 'c1', type: COMMENT_TYPE}}],
  ] as Json[][]) {
    const {io, calls} = barkpark()
    assert.equal((await sendKept(m, io)).status, 200)
    assert.deepEqual(calls, [['send', m]])
  }
})

test('sendKept: a kept document that exists is written (fences and all), then reviewed as stored and published with that review', async () => {
  const {io, calls} = barkpark()
  const patch = {patch: {id: 't1', type: TASK_TYPE, ifRevisionID: 'r1', set: {state: 'done'}}}
  const res = await sendKept([patch, {publish: {id: 't1', type: TASK_TYPE}}], io)
  assert.equal(res.status, 200)
  assert.deepEqual(calls, [['send', [patch]], ['review', {id: 't1', type: TASK_TYPE}], ['send', [approved('t1', TASK_TYPE, 'stored')]]])
  // One answer: the writes' results, then the publish's.
  assert.deepEqual(((await res.json()) as {results: {operation: string}[]}).results.map((r) => r.operation), ['patch', 'publish'])
})

test('sendKept: a fence that refuses (412) stops there: nothing is reviewed or published', async () => {
  const {io, calls} = barkpark({send: (m) => ('patch' in (m[0] as object) ? Response.json({error: {code: 'rev_mismatch'}}, {status: 412}) : undefined)})
  const res = await sendKept([{patch: {id: 't1', type: TASK_TYPE, ifRevisionID: 'r0', set: {}}}, {publish: {id: 't1', type: TASK_TYPE}}], io)
  assert.equal(res.status, 412)
  assert.equal(calls.length, 1)
})

test('sendKept: a write landing between the review and the publish (409) is reviewed again, at most three times', async () => {
  let publishes = 0
  const {io, calls} = barkpark({send: (m) => ('publish' in (m[0] as object) && ++publishes < 3 ? Response.json({error: {code: 'publish_review_stale'}}, {status: 409}) : undefined)})
  assert.equal((await sendKept([{publish: {id: 'c1', type: COMMENT_TYPE}}], io)).status, 200)
  assert.equal(calls.filter(([k]) => k === 'review').length, 3)
  const stuck = barkpark({send: (m) => ('publish' in (m[0] as object) ? Response.json({error: {code: 'publish_review_stale'}}, {status: 409}) : undefined)})
  assert.equal((await sendKept([{publish: {id: 'c1', type: COMMENT_TYPE}}], stuck.io)).status, 409)
  assert.equal(stuck.calls.filter(([k]) => k === 'review').length, 3)
})

test('sendKept: a kept document born in the request is reviewed as it is created, and the request stays one transaction', async () => {
  // Duplicate with translations: the copies, the new group's metadata, its publish (translation-group.ts).
  const seed = seedMutations('translations-a', 'a', 'nb', 'post', 'k1') as Json[]
  const m = [{create: {_id: 'b', _type: 'post', title: 'B'}}, ...seed] as Json[]
  const {io, calls} = barkpark()
  assert.equal((await sendKept(m, io)).status, 200)
  const meta = (seed[0] as {createIfNotExists: Json}).createIfNotExists
  assert.deepEqual(calls, [['review', {id: 'translations-a', type: METADATA_TYPE, create: meta}], ['send', [m[0]!, seed[0]!, approved('translations-a', METADATA_TYPE, 'create')]]])
})

test('sendKept: a createIfNotExists of a group already published (Barkpark: 409 to its review) goes as it was: Barkpark answers the pair as a no-op', async () => {
  const seed = seedMutations('translations-a', 'a', 'nb', 'post', 'k1') as Json[]
  const {io, calls} = barkpark({review: () => Response.json({error: {code: 'conflict'}}, {status: 409})})
  assert.equal((await sendKept(seed, io)).status, 200)
  assert.deepEqual(calls.at(-1), ['send', seed])
})

test('sendKept: linking a translation writes the new document and the fenced metadata in one request, then publishes the metadata reviewed', async () => {
  const meta: Metadata = {_id: 'translations-a', _rev: 'm1', translations: [{_key: 'k1', _type: 'internationalizedArrayReferenceValue', language: 'nb', value: {_type: 'reference', _ref: 'a'}}]} as Metadata
  const link = linkMutations(meta, {id: 'a', language: 'nb'}, {id: 'b', language: 'en'}, 'post', ['k1', 'k2']) as Json[]
  const create = {create: {_id: 'b', _type: 'post'}}
  const {io, calls} = barkpark()
  const res = await sendKept([create, ...link], io)
  assert.equal(res.status, 200)
  assert.deepEqual(calls, [['send', [create, link[0]!]], ['review', {id: 'translations-a', type: METADATA_TYPE}], ['send', [approved('translations-a', METADATA_TYPE, 'stored')]]])
  // translations.ts reads the new document's result first.
  assert.equal(((await res.json()) as {results: {id: string}[]}).results[0]!.id, 'b')
  // Unlinking with members left: the same, fenced patch then the reviewed publish.
  const unlink = unlinkMutations({...meta, translations: [...meta.translations!, {_key: 'k2', _type: 'x', language: 'en', value: {_type: 'reference', _ref: 'b'}}, {_key: 'k3', _type: 'x', language: 'de', value: {_type: 'reference', _ref: 'c'}}]} as Metadata, 'b') as Json[]
  const again = barkpark()
  assert.equal((await sendKept(unlink, again.io)).status, 200)
  assert.deepEqual(again.calls.map(([k]) => k), ['send', 'review', 'send'])
})

test('sendKept: an older Barkpark (no review route, 404) takes a kept publish as it always did; any other refused review stops it', async () => {
  const old = barkpark({review: () => new Response('not found', {status: 404})})
  const bare = {publish: {id: 'c1', type: COMMENT_TYPE}}
  const patch = {patch: {id: 'c1', type: COMMENT_TYPE, set: {state: 'resolved'}}}
  assert.equal((await sendKept([patch, bare], old.io)).status, 200)
  assert.deepEqual(old.calls, [['send', [patch]], ['review', {id: 'c1', type: COMMENT_TYPE}], ['send', [bare]]])
  const denied = barkpark({review: () => Response.json({error: {code: 'publish_not_permitted'}}, {status: 403})})
  assert.equal((await sendKept([patch, bare], denied.io)).status, 403)
  assert.deepEqual(denied.calls.map(([k]) => k), ['send', 'review'])
  // A review answer with no signed review is no review: nothing published.
  const empty = barkpark({review: () => Response.json(null)})
  assert.equal((await sendKept([patch, bare], empty.io)).status, 502)
  assert.deepEqual(empty.calls.map(([k]) => k), ['send', 'review'])
})

// R6 P2, J49 (Barkpark Core ReaderWrites + RequireWritePermission + PublishApproval): a read seat
// may call mutate only (its publish-review answers 403 `forbidden`), and may publish only a
// document written earlier in the same request, which a stored draft's reviewed publish never is.
const forbidden = () => Response.json({error: {code: 'forbidden', message: 'token lacks required permission'}}, {status: 403})

test('J49: a viewer’s resolve of a stored comment is saved and stays its draft (draftWhenReadSeat), nothing published', async () => {
  const patch = {patch: {id: 'c1', type: COMMENT_TYPE, set: {state: 'resolved'}}}
  const bare = {publish: {id: 'c1', type: COMMENT_TYPE}}
  const viewer = barkpark({review: forbidden})
  const res = await sendKept([patch, bare], {...viewer.io, draftWhenReadSeat: true})
  assert.equal(res.status, 200)
  // The resolve alone (the read seat's allowed patch), then the review Barkpark refuses; no publish.
  assert.deepEqual(viewer.calls, [['send', [patch]], ['review', {id: 'c1', type: COMMENT_TYPE}]])
  const body = (await res.json()) as {results: {operation: string}[]; unpublished: unknown}
  assert.deepEqual(body.results.map((r) => r.operation), ['patch'])
  assert.deepEqual(body.unpublished, [{id: 'c1', type: COMMENT_TYPE, reason: 'read_seat'}])
  // The comment module asks for it; nothing else does.
  assert.match(readFileSync(new URL('./comments.ts', import.meta.url), 'utf8'), /sendKept\(mutations, \{send: batched, review: bpReview, draftWhenReadSeat: true\}\)/)
  for (const f of ['./tasks.ts', './vision-shared.ts', './edits.ts']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /draftWhenReadSeat/, f)
})

test('J49: without the option, another refusal, or nothing written in the request, a refused review stays a refusal', async () => {
  const patch = {patch: {id: 'c1', type: COMMENT_TYPE, set: {state: 'open'}}}
  const bare = {publish: {id: 'c1', type: COMMENT_TYPE}}
  assert.equal((await sendKept([patch, bare], barkpark({review: forbidden}).io)).status, 403)
  // A member whose review Barkpark refuses for what it cannot see: not a read seat, never kept as a draft.
  const hidden = barkpark({review: () => Response.json({error: {code: 'publish_not_permitted'}}, {status: 403})})
  assert.equal((await sendKept([patch, bare], {...hidden.io, draftWhenReadSeat: true})).status, 403)
  // A lone publish wrote nothing: there is no change to keep.
  const lone = barkpark({review: forbidden})
  assert.equal((await sendKept([bare], {...lone.io, draftWhenReadSeat: true})).status, 403)
  assert.deepEqual(lone.calls.map(([k]) => k), ['review'])
  // A viewer's new comment is Barkpark's atomic birth: one request, published whole.
  const born = barkpark({review: forbidden})
  const create = [{create: {_id: 'c2', _type: COMMENT_TYPE, message: 'hei'}}, {publish: {id: 'c2', type: COMMENT_TYPE}}] as Json[]
  assert.equal((await sendKept(create, {...born.io, draftWhenReadSeat: true})).status, 200)
  assert.deepEqual(born.calls, [['send', create]])
})
