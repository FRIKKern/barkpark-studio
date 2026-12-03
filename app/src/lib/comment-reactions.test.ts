import {test} from 'node:test'
import assert from 'node:assert/strict'

test("J40 widen: Sanity's reactions toggle per person and group in its order", async () => {
  const {toggleReaction, reactionGroups} = await import('./comment-threads.ts')
  let r = toggleReaction([], ':eyes:', 'a@x', 't1')
  r = toggleReaction(r, ':+1:', 'b@x', 't2')
  r = toggleReaction(r, ':eyes:', 'b@x', 't3')
  assert.deepEqual(reactionGroups(r).map((g) => [g.emoji, g.users]), [['👍', ['b@x']], ['👀', ['a@x', 'b@x']]])
  r = toggleReaction(r, ':eyes:', 'a@x', 't4') // a takes theirs back
  assert.deepEqual(reactionGroups(r).map((g) => [g.shortName, g.users.length]), [[':+1:', 1], [':eyes:', 1]])
})

test('A reaction shows at once on the thread list, and the list kept from before undoes it', async () => {
  const {withReaction, threadsOf, reactionGroups} = await import('./comment-threads.ts')
  const at = '2026-01-01T00:00:00Z'
  const base = {documentId: 'd1', documentType: 'post', fieldPath: 'title', threadId: 't1', message: 'm', authorEmail: 'a@x', createdAt: at}
  const before = [{...base, _id: 'c1'}, {...base, _id: 'c2', parentCommentId: 'c1', reactions: [{_key: 'k', shortName: ':+1:', userId: 'b@x', addedAt: at}]}]
  const counts = (list: typeof before) => threadsOf(list).flatMap((th) => [th.root, ...th.replies]).map((c) => reactionGroups(c.reactions).map((g) => [g.shortName, g.users.length]))

  const after = withReaction(before, 'c2', ':+1:', 'a@x', 't1')!
  assert.deepEqual(counts(after), [[], [[':+1:', 2]]])
  assert.equal(after[0], before[0], 'other comments are kept as they were')
  // The list from before the click is untouched: a refused write puts it back as is.
  assert.deepEqual(counts(before), [[], [[':+1:', 1]]])
  // A second click takes it back, as the server's toggle does.
  assert.deepEqual(counts(withReaction(after, 'c2', ':+1:', 'a@x', 't2')!), [[], [[':+1:', 1]]])
  // Another document's list, or one not loaded yet, is left alone.
  assert.equal(withReaction(before, 'other', ':+1:', 'a@x'), before)
  assert.equal(withReaction(undefined, 'c2', ':+1:', 'a@x'), undefined)
})
