// J66: the Tasks list reads every task page by page, newest first, and holds each one once.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readTaskPages} from './task-activity.ts'

test('a task inserted between two page reads appears once in the result', async () => {
  // Tasks 1000..2, newest first; task 1001 is created right after the first page is read.
  const tasks = Array.from({length: 999}, (_, i) => ({_id: String(1000 - i)}))
  let reads = 0
  const read = async (offset: number) => {
    if (reads++ === 1) tasks.unshift({_id: '1001'})
    const documents = tasks.slice(offset, offset + 500)
    return {documents, hasMore: offset + 500 < tasks.length}
  }
  const ids = (await readTaskPages(read, 500)).map((t) => t._id)
  assert.equal(ids.filter((id) => id === '501').length, 1)
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(ids.length, 999)
})

test('pages stop at the first short page', async () => {
  const offsets: number[] = []
  const docs = await readTaskPages(async (offset) => {
    offsets.push(offset)
    return {documents: offset ? [{_id: 'c'}] : [{_id: 'a'}, {_id: 'b'}], hasMore: true}
  }, 2)
  assert.deepEqual(docs.map((d) => d._id), ['a', 'b', 'c'])
  assert.deepEqual(offsets, [0, 2])
})
