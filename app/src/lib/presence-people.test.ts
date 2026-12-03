// J07: presence per person, and Sanity's avatar stack overflow.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {blockPeople, people, stack, withoutSelf} from './presence-people.ts'

const s = (sessionId: string, name: string, documentId: string | null = null, field: string | null = null) => ({sessionId, name, color: `c-${sessionId}`, documentId, field})

test('one person per name, in the first session colour, at the place they moved to last', () => {
  const all = [s('1', 'Ada', 'post-01', 'title'), s('2', 'Grace'), s('3', 'Ada', 'post-02', 'excerpt')]
  const seen = new Map([['1', 10], ['3', 20]])
  assert.deepEqual(people(all, seen).map((p) => [p.name, p.color, p.documentId, p.field, p.sessions]), [
    ['Ada', 'c-1', 'post-02', 'excerpt', 2],
    ['Grace', 'c-2', null, null, 1],
  ])
  // A later move to no document still shows the last document the person is in.
  assert.equal(people([s('1', 'Ada', 'post-01'), s('3', 'Ada')], new Map([['3', 30]]))[0]!.documentId, 'post-01')
})

test('signed in, your own tabs are left out (by your whole email); shared sign-in leaves everyone in', () => {
  const all = [s('1', 'ada@a.com'), s('2', 'grace@a.com'), s('3', 'ada@a.com'), s('4', 'ada@b.com')]
  assert.deepEqual(withoutSelf(all, 'ada@a.com').map((p) => p.sessionId), ['2', '4'], 'ada@b.com is someone else')
  assert.deepEqual(withoutSelf(all, null).map((p) => p.sessionId), ['1', '2', '3', '4'])
  assert.equal(people(all).length, 3, 'two people sharing a local part stay two')
})

test('the stack shows up to max, then max - 1 and a counter of the rest (never a counter of 1)', () => {
  const n = (k: number) => Array.from({length: k}, (_, i) => i + 1)
  assert.deepEqual(stack(n(3), 3), {hidden: 0, shown: [1, 2, 3]})
  assert.deepEqual(stack(n(4), 3), {hidden: 2, shown: [3, 4]})
  assert.deepEqual(stack(n(7), 3), {hidden: 5, shown: [6, 7]})
  assert.deepEqual(stack(n(2), 2), {hidden: 0, shown: [1, 2]})
  assert.deepEqual(stack(n(3), 2), {hidden: 2, shown: [3]})
})

test('a Portable Text field groups the people by the block their caret is in, in the value order', () => {
  const value = [{_key: 'p1'}, {_key: 'p2'}, {_key: 'p3'}]
  const at = (sessionId: string, blockId: string | null) => ({sessionId, selection: blockId ? {anchor: {blockId}, head: {blockId}} : null})
  const groups = blockPeople(value, [at('1', 'p3'), at('2', 'p1'), at('3', 'p3')])
  // Two people in one block are one stack; blocks come in the order of the text.
  assert.deepEqual(groups.map((g) => [g.blockId, g.people.map((p) => p.sessionId)]), [['p1', ['2']], ['p3', ['1', '3']]])
  // No selection: no block. A block key the value does not have: dropped.
  assert.deepEqual(blockPeople(value, [at('1', null), {sessionId: '2'}, at('3', 'gone')]), [])
  // The head is where they are: a selection dragged from p1 into p2 shows at p2.
  assert.deepEqual(blockPeople(value, [{sessionId: '1', selection: {anchor: {blockId: 'p1'}, head: {blockId: 'p2'}}}]).map((g) => g.blockId), ['p2'])
  assert.deepEqual(blockPeople(undefined, [at('1', 'p1')]), [])
})
