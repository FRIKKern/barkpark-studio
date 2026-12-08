import type {Editor, PortableTextBlock, PortableTextTextBlock} from '@portabletext/editor'
import {defineBehavior, effect, forward} from '@portabletext/editor/behaviors'
import {isText, keyOf} from './pt-merge.ts'
import {equal, freshItems} from './pt-value.ts'

type Change = {from: PortableTextBlock[]; to: PortableTextBlock[]}
type Step = {before: PortableTextBlock[]; value: PortableTextBlock[]; change: Change; keys: string[]; undoing: boolean}

// Copy just the edits between two editor values onto the value used for the save.
function applyChange(from: unknown[], to: unknown[], onto: unknown[]) {
  return equal(from, to) ? onto : freshItems(from, to, onto)
}

function newKeys(from: PortableTextBlock[], to: PortableTextBlock[]): string[] {
  const had = new Set(from.map((b) => b._key))
  return to.filter((b) => !had.has(b._key)).map((b) => b._key).sort()
}

/** The editor's structural undo drops whole split blocks, including words added to them since. */
export function splitPasteHistory(editor: Pick<Editor, 'getSnapshot' | 'registerBehavior'>) {
  const pastes = new Map<string, Change>()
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
        const keys = newKeys(from, to)
        if (!keys.length || newKeys(to, from).length) return
        pastes.set(JSON.stringify(keys), {from, to})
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
        if (newKeys(split, unsplit).length) return
        const keys = newKeys(unsplit, split)
        const paste = pastes.get(JSON.stringify(keys))
        if (paste) pending.push({before: from, value: to, change: undoing ? {from: paste.to, to: paste.from} : paste, keys, undoing})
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
      const prior = Array.isArray(base) ? base : []
      const had = new Set(prior.map(keyOf))
      const has = new Set((next ?? []).map(keyOf))
      const splits = new Map<string, Step>()
      for (const step of steps) {
        const key = JSON.stringify(step.keys)
        splits.delete(key)
        splits.set(key, step)
      }
      const changes = [...splits.values()].filter(({keys, undoing}) =>
        keys.every((key) => had.has(key) === undoing && has.has(key) !== undoing))
      const [first, ...rest] = changes
      const after = asStored(next ?? [])
      if (!first) {
        if (steps.length === splits.size || steps.some(({keys}) => keys.some((key) => had.has(key) !== has.has(key)))) return
        // An undo and redo can leave the same keys but lose words in a reinserted block.
        // Keep the value before the pair and use the native result only to measure later edits.
        return {from: prior, to: applyChange(asStored(steps.at(-1)!.value), after, asStored(steps[0]!.before))}
      }

      // Use the original paste for the split itself and the editor's snapshots for any
      // edits on either side of it. A mutation can include more than one history step.
      const from = applyChange(asStored(first.before), prior, asStored(first.change.from))
      let to = asStored(first.change.to)
      let value = asStored(first.value)
      for (const step of rest) {
        to = applyChange(value, asStored(step.before), to)
        to = applyChange(asStored(step.change.from), asStored(step.change.to), to)
        value = asStored(step.value)
      }
      return {from, to: applyChange(value, after, to)}
    },
  }
}
