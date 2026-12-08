import type {Editor, PortableTextBlock, PortableTextTextBlock} from '@portabletext/editor'
import {defineBehavior, effect, forward} from '@portabletext/editor/behaviors'
import {isText, keyOf} from './pt-merge.ts'
import {equal} from './pt-value.ts'

type Change = {from: PortableTextBlock[]; to: PortableTextBlock[]}

function newKeys(from: PortableTextBlock[], to: PortableTextBlock[]): string[] {
  const had = new Set(from.map((b) => b._key))
  return to.filter((b) => !had.has(b._key)).map((b) => b._key).sort()
}

/** The editor's structural undo drops whole split blocks, including words added to them since. */
export function splitPasteHistory(editor: Editor) {
  const pastes = new Map<string, Change>()
  const pending: {value: PortableTextBlock[]; change: Change}[] = []
  let pasting = false
  const value = () => editor.getSnapshot().context.value ?? []
  const record = defineBehavior({
    on: 'clipboard.paste',
    guard: ({snapshot}) => snapshot.context.selection?.focus.path.length === 3,
    actions: [({event, snapshot}) => [
      effect(() => { pasting = true }),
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
        const paste = pastes.get(JSON.stringify(newKeys(unsplit, split)))
        if (paste) pending.push({value: to, change: undoing ? {from: paste.to, to: paste.from} : paste})
      }),
    ]],
  })
  return {
    listen() {
      const off = [record, insert, history('history.undo'), history('history.redo')].map((behavior) => editor.registerBehavior({behavior}))
      return () => off.forEach((stop) => stop())
    },
    take(next: PortableTextBlock[] | undefined): Change | undefined {
      // A previous edit can still be waiting for its mutation event when undo is pressed.
      const at = pending.findIndex(({value}) => equal(next ?? [], value))
      if (at >= 0) return pending.splice(0, at + 1).at(-1)?.change
    },
  }
}
