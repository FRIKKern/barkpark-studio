import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Editor, PortableTextBlock, PortableTextTextBlock} from '@portabletext/editor'
import type {Behavior, BehaviorEvent} from '@portabletext/editor/behaviors'
import {splitPasteHistory} from './pt-split-undo.ts'

const block = (key: string, text: string): PortableTextTextBlock => ({
  _type: 'block', _key: key, style: 'normal', markDefs: [],
  children: [{_type: 'span', _key: 's-' + key, text, marks: []}],
})
const plain = [block('a', 'Start text'), block('b', 'More text')]
const split = [block('a', 'x'), block('new', 'Start text'), plain[1]!]
const withWords = [split[0]!, block('new', 'Start text from another editor'), plain[1]!]
const asStored = (value: PortableTextBlock[]) => value

function setup(initial: PortableTextBlock[]) {
  let value = initial
  const behaviors = new Map<string, Behavior>()
  const editor: Pick<Editor, 'getSnapshot' | 'registerBehavior'> = {
    getSnapshot: () => ({
      context: {
        value, selection: {focus: {path: [{_key: 'a'}, 'children', {_key: 's-a'}]}},
        schema: {span: {name: 'span'}}, keyGenerator: () => 'new-span',
      },
    }) as ReturnType<Editor['getSnapshot']>,
    registerBehavior: ({behavior}) => {
      behaviors.set(behavior.on, behavior)
      return () => { behaviors.delete(behavior.on) }
    },
  }
  const history = splitPasteHistory(editor)
  history.listen()

  // Run the registered actions in the same order as the editor's synchronous forwarding.
  const run = (event: BehaviorEvent, forward: (event: BehaviorEvent) => void) => {
    const behavior = behaviors.get(event.type)!
    const input = {event, snapshot: editor.getSnapshot(), dom: {} as Editor['dom']}
    const allowed = behavior.guard ? behavior.guard(input) : true
    if (!allowed) return forward(event)
    for (const actions of behavior.actions) for (const action of actions(input, allowed)) {
      if (action.type === 'effect') action.effect({send: () => {}})
      if (action.type === 'forward') forward(action.event)
    }
  }
  const paste = {type: 'clipboard.paste'} as BehaviorEvent
  const set = (next: PortableTextBlock[]) => { value = next }
  const undo = (next: PortableTextBlock[]) => run({type: 'history.undo'}, () => set(next))
  const redo = (next: PortableTextBlock[]) => run({type: 'history.redo'}, () => set(next))
  return {history, run, paste, set, undo, redo}
}

test('a split undo includes the edits made before its save', () => {
  const {history, run, paste, set, undo} = setup(plain)
  run(paste, () => set(split))
  set(withWords)
  undo(plain)
  const next = [block('a', '!Start text'), plain[1]!]
  const change = history.take(withWords, next, asStored)
  assert.ok(change?.changed)
  assert.deepEqual(change.apply(withWords), [block('a', '!Start text from another editor'), plain[1]])
  assert.equal(history.take(withWords, plain, asStored), undefined)
})

test('an unrelated mutation clears a split undo', () => {
  const {history, run, paste, set, undo} = setup(plain)
  run(paste, () => set(split))
  undo(plain)
  assert.equal(history.take(split, split, asStored), undefined)
  assert.equal(history.take(split, plain, asStored), undefined, 'the old undo cannot replay later')
})

test('undo and redo in one mutation keep the split and its words', () => {
  const {history, run, paste, set, undo, redo} = setup(plain)
  run(paste, () => set(split))
  set(withWords)
  undo(plain)
  redo(split)
  const change = history.take(withWords, split, asStored)
  assert.ok(change)
  assert.equal(change.changed, false)
  assert.deepEqual(change.apply(withWords), withWords)
})

test('two split undos in one mutation keep words from both splits', () => {
  const {history, run, paste, set, undo} = setup(plain)
  const twice = [...split.slice(0, 2), block('b', 'y'), block('newer', 'More text')]
  const remote = [...withWords.slice(0, 2), twice[2]!, block('newer', 'More text from a second editor')]
  run(paste, () => set(split))
  run(paste, () => set(twice))
  set(remote)
  undo(withWords)
  undo(plain)
  const change = history.take(remote, plain, asStored)!
  assert.deepEqual(change.apply(remote), [
    block('a', 'Start text from another editor'), block('b', 'More text from a second editor'),
  ])
})

test('a canceled undo keeps its words while another split undo saves', () => {
  const {history, run, paste, set, undo, redo} = setup(plain)
  const twice = [...split.slice(0, 2), block('b', 'y'), block('newer', 'More text')]
  const remote = [...withWords.slice(0, 2), twice[2]!, block('newer', 'More text from a second editor')]
  run(paste, () => set(split))
  run(paste, () => set(twice))
  set(remote)
  undo(withWords)
  undo(plain)
  redo(split)
  const change = history.take(remote, split, asStored)!
  assert.deepEqual(change.apply(remote), [...withWords.slice(0, 2), block('b', 'More text from a second editor')])
})

test('an ordinary undo before the split undo is included in the same mutation', () => {
  const {history, run, paste, set, undo} = setup(plain)
  run(paste, () => set(split))
  const edited = [...withWords.slice(0, 2), block('b', 'Now More text')]
  set(edited)
  undo(withWords)
  undo(plain)
  const change = history.take(edited, plain, asStored)!
  assert.deepEqual(change.apply(edited), [block('a', 'Start text from another editor'), plain[1]])
})

test('a throwing clipboard paste leaves later block inserts alone', async () => {
  const {run, paste} = setup(plain)
  const inserted = {...plain[0]!, _key: 'new'}
  const insert = {type: 'insert.block', placement: 'after', block: inserted} as const
  const checkInsert = (event: BehaviorEvent) => {
    assert.equal(event.type, 'insert.block')
    assert.notEqual(event.block, inserted)
    assert.deepEqual(event.block, {...inserted, children: [{...inserted.children[0], _key: 'new-span'}]})
  }
  assert.throws(() => run(paste, () => {
    run(insert, checkInsert)
    throw new Error('paste failed')
  }), /paste failed/)
  await Promise.resolve()
  run(insert, (event) => assert.equal(event, insert))
  run(paste, () => run(insert, checkInsert))
})
