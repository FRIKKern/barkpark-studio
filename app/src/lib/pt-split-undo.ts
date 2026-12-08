import type {Editor, EditorSelection, EditorSelectionPoint, PortableTextBlock, PortableTextTextBlock} from '@portabletext/editor'
import {defineBehavior, effect, forward} from '@portabletext/editor/behaviors'
import {getSelectionEndPoint, getSelectionStartPoint} from '@portabletext/editor/utils'
import {isText, keyOf, rebaseTextPaste, textOf} from './pt-merge.ts'
import {equal, freshItems, spanTextChanges} from './pt-value.ts'

type Paste = {from: PortableTextBlock[]; to: PortableTextBlock[]; added: string[]; removed: string[]}
type ClipboardEdit = {from: PortableTextBlock[]; to: PortableTextBlock[]; selection: NonNullable<EditorSelection>}
type Step = {before: PortableTextBlock[]; value: PortableTextBlock[]; paste: Paste; undoing: boolean; following: ClipboardEdit[]}
type Edit = {from: unknown[]; to: unknown[]; selection?: NonNullable<EditorSelection>}

function pointIn(blocks: unknown[], point: EditorSelectionPoint) {
  if (point.path.length !== 3 || point.path[1] !== 'children') return
  const blockKey = keyOf(point.path[0])
  const childKey = keyOf(point.path[2])
  if (!blockKey || !childKey) return
  const index = blocks.findIndex((b) => keyOf(b) === blockKey)
  const block = blocks[index]
  if (!isText(block)) return
  const child = block.children.findIndex((c) => keyOf(c) === childKey)
  const text = block.children[child]?.text
  if (typeof text !== 'string' || point.offset < 0 || point.offset > text.length) return
  return {index, offset: textOf({children: block.children.slice(0, child)}).length + point.offset}
}

function applyEdit({from, to, selection}: Edit, onto: unknown[]) {
  if (!selection) return freshItems(from, to, onto)
  const start = pointIn(from, getSelectionStartPoint(selection))
  const end = pointIn(from, getSelectionEndPoint(selection))
  if (!start || !end || start.index > end.index) return freshItems(from, to, onto)

  // The blocks just outside the selection still bound the paste, even when it adds
  // paragraphs or removes the keys of paragraphs inside the selection.
  const left = keyOf(from[start.index - 1])
  const right = keyOf(from[end.index + 1])
  const between = (blocks: unknown[]) => {
    const first = left ? blocks.findIndex((b) => keyOf(b) === left) + 1 : 0
    const last = right ? blocks.findIndex((b) => keyOf(b) === right) : blocks.length
    if ((!left || first > 0) && last > first) return {first, blocks: blocks.slice(first, last)}
  }
  const before = from.slice(start.index, end.index + 1)
  const restored = between(onto)?.blocks
  const pasted = between(to)
  if (!restored || !pasted || restored.length !== before.length ||
    !before.every(isText) || !restored.every(isText) || !pasted.blocks.every(isText)) return freshItems(from, to, onto)
  const changes = before.map((b, i) => equal(b, restored[i]) ? [] : spanTextChanges(b, restored[i]))
  if (changes.some((change) => change === null) || !changes.some((change) => change?.length)) return freshItems(from, to, onto)

  const endOffset = before.slice(0, -1).reduce((offset, b) => offset + textOf(b).length + 1, end.offset)
  const rebased = rebaseTextPaste(before, pasted.blocks, restored, start.offset, endOffset)
  if (!rebased) return freshItems(from, to, onto)
  // The paste now includes the restored text. Only merge other changes from storage.
  return freshItems(
    [...from.slice(0, start.index), ...restored, ...from.slice(end.index + 1)],
    [...to.slice(0, pasted.first), ...rebased, ...to.slice(pasted.first + pasted.blocks.length)],
    onto,
  )
}

function newKeys(from: PortableTextBlock[], to: PortableTextBlock[]): string[] {
  const had = new Set(from.map((b) => b._key))
  return to.filter((b) => !had.has(b._key)).map((b) => b._key).sort()
}

/** The editor's structural undo drops whole split blocks, including words added to them since. */
export function splitPasteHistory(editor: Pick<Editor, 'getSnapshot' | 'registerBehavior'>) {
  const pastes = new Map<string, Paste>()
  const pending: Step[] = []
  let pasting = false
  const value = () => editor.getSnapshot().context.value ?? []
  const record = defineBehavior({
    on: 'clipboard.paste',
    guard: ({snapshot}) => snapshot.context.selection?.focus.path.length === 3,
    actions: [({event, snapshot}) => [
      effect(() => {
        pasting = true
        // Forwarding runs synchronously and can throw before the next effect.
        queueMicrotask(() => { pasting = false })
      }),
      forward(event),
      effect(() => {
        pasting = false
        const from = snapshot.context.value ?? []
        const to = value()
        const selection = snapshot.context.selection
        if (selection) pending.at(-1)?.following.push({from, to, selection})
        const added = newKeys(from, to)
        if (!added.length) return
        const removed = newKeys(to, from)
        pastes.set(JSON.stringify([added, removed]), {from, to, added, removed})
        // Match the editor's limit on history steps.
        if (pastes.size > 1000) pastes.delete(pastes.keys().next().value!)
      }),
    ]],
  })
  const insert = defineBehavior({
    on: 'insert.block',
    guard: ({event}) => pasting && event.placement === 'after' && isText(event.block),
    actions: [({event, snapshot}) => {
      const block = event.block as PortableTextTextBlock
      const keys = new Set(value().flatMap((item) => isText(item) ? item.children.map(keyOf) : []))
      // The editor can copy the same span key into several paragraphs. Give the new spans
      // keys before insertion so a save's merge cannot rename a span used by native undo.
      const children = block.children.map((child) => child._type === snapshot.context.schema.span.name && keys.has(child._key)
        ? {...child, _key: snapshot.context.keyGenerator()} : child)
      return [forward({...event, block: {...block, children}})]
    }],
  })
  const history = (type: 'history.undo' | 'history.redo') => defineBehavior({
    on: type,
    guard: () => pastes.size > 0,
    actions: [({event, snapshot}) => [
      forward(event),
      effect(() => {
        const from = snapshot.context.value ?? []
        const to = value()
        const undoing = type === 'history.undo'
        const [unsplit, split] = undoing ? [to, from] : [from, to]
        const paste = pastes.get(JSON.stringify([newKeys(unsplit, split), newKeys(split, unsplit)]))
        if (paste) pending.push({before: from, value: to, paste, undoing, following: []})
      }),
    ]],
  })
  return {
    listen() {
      const off = [record, insert, history('history.undo'), history('history.redo')].map((behavior) => editor.registerBehavior({behavior}))
      return () => off.forEach((stop) => stop())
    },
    take(base: unknown, next: PortableTextBlock[] | undefined, asStored: (value: PortableTextBlock[]) => unknown[]) {
      const steps = pending.splice(0)
      if (!steps.length) return
      const prior: unknown[] = Array.isArray(base) ? base : []
      const had = new Set(prior.map(keyOf))
      const has = new Set((next ?? []).map(keyOf))
      const unmatched = new Map<Paste, number>()
      const pairs = new Map<number, number>()
      for (const [i, step] of steps.entries()) {
        const previous = unmatched.get(step.paste)
        if (previous !== undefined && steps[previous]!.undoing !== step.undoing) {
          pairs.set(previous, i)
          unmatched.delete(step.paste)
        } else unmatched.set(step.paste, i)
      }

      const edits: Edit[] = []
      const add = (from: unknown[], to: unknown[], selection?: NonNullable<EditorSelection>) => {
        if (!equal(from, to)) edits.push({from, to, selection})
      }
      const touched = new Set<string>()
      let before = prior
      for (let i = 0; i < steps.length; i++) {
        const {before: start, paste, undoing} = steps[i]!
        const [inserted, deleted] = undoing ? [paste.removed, paste.added] : [paste.added, paste.removed]
        const paired = pairs.get(i)
        if (paired !== undefined) i = paired
        // A paste that was never saved can be undone in the same batch as a saved paste.
        // Leave its net effect in the ordinary edits around the saved paste.
        if (inserted.some((key) => had.has(key)) || deleted.some((key) => !had.has(key))) continue

        add(before, asStored(start))
        for (const key of [...inserted, ...deleted]) touched.add(key)
        if (paired === undefined) {
          for (const key of inserted) had.add(key)
          for (const key of deleted) had.delete(key)
          const {from, to} = paste
          add(asStored(undoing ? to : from), asStored(undoing ? from : to))
        }
        // Undo and redo cancel, including the history between them. Measure later edits
        // from what the editor actually showed, which may have lost another editor's text.
        const step = steps[i]!
        before = asStored(step.value)
        for (const paste of step.following) {
          for (const key of newKeys(paste.from, paste.to)) had.add(key)
          for (const key of newKeys(paste.to, paste.from)) had.delete(key)
          const from = asStored(paste.from)
          const to = asStored(paste.to)
          add(before, from)
          add(from, to, paste.selection)
          before = to
        }
      }
      if (!touched.size || [...touched].some((key) => had.has(key) !== has.has(key))) return
      add(before, asStored(next ?? []))

      return {
        changed: edits.length > 0,
        apply: (now: unknown) => edits.reduce<unknown[]>((onto, edit) => applyEdit(edit, onto), Array.isArray(now) ? now : prior),
      }
    },
  }
}
