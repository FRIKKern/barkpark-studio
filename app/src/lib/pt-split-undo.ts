import type {Editor, PortableTextBlock, PortableTextTextBlock} from '@portabletext/editor'
import {defineBehavior, effect, forward} from '@portabletext/editor/behaviors'
import {isText, keyOf} from './pt-merge.ts'
import {equal, freshItems, remoteBlockPatches} from './pt-value.ts'

type Value = PortableTextBlock[]
type Paste = {from: Value; to: Value; added: string[]; removed: string[]; omitted: string[]}
type Step = {before: Value; native: Value; recovered: Value; current: unknown[]; paste: Paste; undoing: boolean; omitted: string[]}
type AsStored = (value: Value) => unknown[]
type Storage = {base: unknown; now: unknown; asStored: AsStored}
type Edit = (onto: unknown[]) => unknown[]

function newKeys(from: Value, to: Value): string[] {
  const had = new Set(from.map((b) => b._key))
  return to.filter((b) => !had.has(b._key)).map((b) => b._key).sort()
}

function inverse(paste: Paste, undoing: boolean, omitted: string[], asStored: AsStored) {
  if (undoing) return [asStored(paste.to), asStored(paste.from)] as const
  return [asStored(paste.from), asStored(paste.to.filter((block) => !omitted.includes(block._key)))] as const
}

function pasteWithDeletedBlocks(pastes: Iterable<Paste>, undoing: boolean, split: Value, added: string[], removed: string[]) {
  if (!added.length) return
  const present = new Set(split.map(keyOf))
  // Native history skips blocks that a collaborator deleted. The remaining
  // inserted keys still identify the paste, along with any blocks it replaced.
  for (const paste of pastes) {
    if (!equal(paste.removed, removed)) continue
    const expected = paste.added.filter((key) => undoing ? present.has(key) : !paste.omitted.includes(key))
    if (equal(expected, added)) return paste
  }
}

function changes(steps: Step[], base: unknown, next: Value, asStored: AsStored) {
  const prior: unknown[] = Array.isArray(base) ? base : []
  const had = new Set(prior.map(keyOf))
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
  const add = (from: unknown[], to: unknown[]) => {
    if (!equal(from, to)) edits.push((onto) => freshItems(from, to, onto))
  }
  let handled = false
  let before = prior
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!
    const {before: start, paste, undoing, omitted} = step
    const [inserted, deleted] = undoing ? [paste.removed, paste.added] : [paste.added.filter((key) => !omitted.includes(key)), paste.removed]
    const paired = pairs.get(i)
    if (paired !== undefined) i = paired
    // An unsaved paste and its undo belong to the ordinary edit around these steps.
    const missing = undoing ? !deleted.some((key) => had.has(key)) : deleted.some((key) => !had.has(key))
    if (inserted.some((key) => had.has(key)) || missing) continue

    handled = true
    add(before, asStored(start))
    if (paired === undefined) {
      for (const key of inserted) had.add(key)
      for (const key of deleted) had.delete(key)
      const [from, to] = inverse(paste, undoing, omitted, asStored)
      // Reuse the exact restored blocks when storage hasn't advanced. Otherwise
      // replay the paste's inverse against the newer value before merging later edits.
      edits.push((onto) => equal(onto, step.current) ? asStored(step.recovered) : freshItems(from, to, onto))
    }
    before = asStored(steps[i]!.recovered)
    // Account for ordinary edits between history steps too (a paste can add or remove blocks).
    const following = steps[i + 1]?.before ?? next
    for (const key of newKeys(steps[i]!.recovered, following)) had.add(key)
    for (const key of newKeys(following, steps[i]!.recovered)) had.delete(key)
  }
  if (!handled) return
  add(before, asStored(next))
  return {
    changed: edits.length > 0,
    apply: (now: unknown) => edits.reduce<unknown[]>((onto, edit) => edit(onto), Array.isArray(now) ? now : prior),
  }
}

/** The editor's structural undo drops whole split blocks, including words added to them since. */
export function splitPasteHistory(editor: Pick<Editor, 'getSnapshot' | 'registerBehavior' | 'send'>, storage: () => Storage) {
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
        const added = newKeys(from, to)
        if (!added.length) return
        const removed = newKeys(to, from)
        pastes.set(JSON.stringify([added, removed]), {from, to, added, removed, omitted: []})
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
  const settled = defineBehavior({
    on: 'custom.split-paste-recovered',
    guard: () => pending.length > 0,
    actions: [() => [effect(() => { pending.at(-1)!.recovered = value() })]],
  })
  const history = (type: 'history.undo' | 'history.redo') => defineBehavior({
    on: type,
    guard: () => pastes.size > 0,
    actions: [({event, snapshot}) => [
      forward(event),
      effect(() => {
        const before = snapshot.context.value ?? []
        const native = value()
        const undoing = type === 'history.undo'
        const [unsplit, split] = undoing ? [native, before] : [before, native]
        const added = newKeys(unsplit, split)
        const removed = newKeys(split, unsplit)
        const paste = pastes.get(JSON.stringify([added, removed]))
          ?? pasteWithDeletedBlocks(pastes.values(), undoing, split, added, removed)
        if (!paste) return
        if (undoing) paste.omitted = paste.added.filter((key) => !added.includes(key))

        const {base, now, asStored} = storage()
        const current = changes(pending, base, before, asStored)?.apply(now) ?? freshItems(base, asStored(before), now)
        const [from, to] = inverse(paste, undoing, paste.omitted, asStored)
        const recovered = freshItems(from, to, current) as Value
        const step = {before, native, recovered, current, paste, undoing, omitted: paste.omitted}
        pending.push(step)

        // Native history advances the undo/redo stack. Reconcile its value in the same
        // editor event, before a subsequent keystroke or paste can act on missing text.
        // A patch frame updates the model without adding another step to native history.
        const patches = remoteBlockPatches(native, recovered, native)
        if (patches.length) {
          editor.send({type: 'patches', patches: patches as never, snapshot: recovered})
          editor.send({type: 'custom.split-paste-recovered'})
        }
      }),
    ]],
  })
  return {
    hasPending: () => pending.length > 0,
    listen() {
      const off = [record, insert, history('history.undo'), history('history.redo'), settled].map((behavior) => editor.registerBehavior({behavior}))
      return () => off.forEach((stop) => stop())
    },
    valueForMutation(next: Value | undefined) {
      const step = pending.at(-1)
      // A mutation with only the undo still carries native's value. The patch frame is
      // silent, so use the recovered value from the editor for that mutation.
      if (step && equal(next, step.native) && !equal(next, value())) return step.recovered
      return next
    },
    take(base: unknown, next: Value | undefined, asStored: AsStored) {
      const steps = pending.splice(0)
      if (!steps.length) return
      if (steps.length === 1 && equal(asStored(next ?? []), base)) return
      return changes(steps, base, next ?? [], asStored)
    },
  }
}
