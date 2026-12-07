// J07: presence per person, and Sanity's avatar stack overflow.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {byBlock, people, stack, withoutSelf} from './presence-people.ts'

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

test('block presence: everyone whose caret is in a block, one group per block in the value order', () => {
  const at = (sessionId: string, blockId: string | null) => ({sessionId, selection: blockId ? {anchor: {blockId, offset: 0}, head: {blockId, offset: 0}} : null})
  const value = [{_key: 'a'}, {_key: 'b'}, {_key: 'c'}]
  // Two people in one block are one stack; blocks in the value's order, not the people's.
  assert.deepEqual(
    byBlock(value, [at('1', 'c'), at('2', 'a'), at('3', 'c')]).map((g) => [g.key, g.people.map((p) => p.sessionId)]),
    [['a', ['2']], ['c', ['1', '3']]],
  )
  // No selection: not in a block.
  assert.deepEqual(byBlock(value, [at('1', null), {sessionId: '2', selection: null}]), [])
  // A block key the value does not have is dropped.
  assert.deepEqual(byBlock(value, [at('1', 'gone'), at('2', 'b')]).map((g) => g.key), ['b'])
  assert.deepEqual(byBlock(undefined, [at('1', 'a')]), [])
})
