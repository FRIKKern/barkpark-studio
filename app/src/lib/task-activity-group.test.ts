// J66: a field changed again within two minutes folds into its own line, even with another field changed in between.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {taskChanges, type TaskSnapshot} from './task-activity.ts'

const A = 'a@example.com'
const B = 'b@example.com'
const at = (second: number) => new Date(Date.UTC(2026, 10, 15, 10, 0, second)).toISOString()
const snap = (second: number, actor: string, content: TaskSnapshot['content']): TaskSnapshot => ({at: at(second), actor, content})
const lines = (changes: ReturnType<typeof taskChanges>) => changes.map((c) => [c.field, c.from, c.to])

test('activity: title, then title and description, then title again by the same person is one title line', () => {
  const changes = taskChanges([snap(0, A, {title: 'A'}), snap(30, A, {title: 'B', description: 'X'}), snap(60, A, {title: 'C', description: 'X'})])
  assert.deepEqual(lines(changes), [
    ['title', 'A', 'C'],
    ['description', null, 'X'],
  ])
  assert.equal(changes[0]!.at, at(60))
})

test('activity: a title set back where it started across another change leaves only the other line', () => {
  const changes = taskChanges([snap(0, A, {title: 'A'}), snap(30, A, {title: 'B', description: 'X'}), snap(60, A, {title: 'A', description: 'X'})])
  assert.deepEqual(lines(changes), [['description', null, 'X']])
})

test('activity: a later change by someone else, or after two minutes, stays its own line', () => {
  const other = taskChanges([snap(0, A, {title: 'A'}), snap(30, B, {title: 'B', description: 'X'}), snap(60, A, {title: 'C', description: 'X'})])
  assert.deepEqual(lines(other), [
    ['title', 'A', 'B'],
    ['description', null, 'X'],
    ['title', 'B', 'C'],
  ])
  // Someone else changed the title in between: the first person's older line is not folded into.
  const between = taskChanges([snap(0, A, {title: 'A'}), snap(20, A, {title: 'B'}), snap(40, B, {title: 'C'}), snap(60, A, {title: 'D'})])
  assert.deepEqual(lines(between), [
    ['title', 'A', 'B'],
    ['title', 'B', 'C'],
    ['title', 'C', 'D'],
  ])
  const late = taskChanges([snap(0, A, {title: 'A'}), snap(30, A, {title: 'B', description: 'X'}), snap(200, A, {title: 'C', description: 'X'})])
  assert.deepEqual(lines(late), [
    ['title', 'A', 'B'],
    ['description', null, 'X'],
    ['title', 'B', 'C'],
  ])
})
