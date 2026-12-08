import type {Editor, PortableTextBlock, PortableTextTextBlock} from '@portabletext/editor'
import {defineBehavior, effect, forward} from '@portabletext/editor/behaviors'
import {isText, keyOf} from './pt-merge.ts'
import {equal, freshItems, spanTextChanges} from './pt-value.ts'

type Paste = {from: PortableTextBlock[]; to: PortableTextBlock[]; added: string[]; removed: string[]}
type Step = {before: PortableTextBlock[]; value: PortableTextBlock[]; paste: Paste; undoing: boolean}
type Edit = {from: unknown[]; to: unknown[]; keepTail: boolean}

// An edit after undo can end exactly where the undo recovered another editor's text.
// Keep that text after the edit, including after any punctuation the edit adds.
function applyEdit({from, to, keepTail}: Edit, onto: unknown[]) {
  if (!keepTail) return freshItems(from, to, onto)
  const before = new Map(from.map((block) => [keyOf(block), block]))
  const held = new Map(onto.map((block) => [keyOf(block), block]))
  const rebased = new Map<string, unknown>()
  const next = to.map((block) => {
    const key = keyOf(block)
    const old = before.get(key)
    const now = held.get(key)
    if (!key || !isText(old) || !isText(block) || !isText(now) ||
      !spanTextChanges(old, block)?.length || !spanTextChanges(old, now)?.length) return block
    const children = now.children.map((child, i) => {
      const was = old.children[i]?.text
      const edit = block.children[i]?.text
      if (was === edit || child.text === edit) return child
      if (typeof was !== 'string' || typeof edit !== 'string' ||
        typeof child.text !== 'string' || !child.text.startsWith(was)) return undefined
      return {...child, text: edit + child.text.slice(was.length)}
    })
    if (children.includes(undefined)) return block
    rebased.set(key, now)
    return {...block, children}
  })
  return freshItems(from.map((block) => rebased.get(keyOf(block) ?? '') ?? block), next, onto)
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
        if (paste) pending.push({before: from, value: to, paste, undoing})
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
      const add = (from: unknown[], to: unknown[], keepTail: boolean) => {
        if (!equal(from, to)) edits.push({from, to, keepTail})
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

        add(before, asStored(start), touched.size > 0)
        for (const key of [...inserted, ...deleted]) touched.add(key)
        if (paired === undefined) {
          for (const key of inserted) had.add(key)
          for (const key of deleted) had.delete(key)
          const {from, to} = paste
          add(asStored(undoing ? to : from), asStored(undoing ? from : to), false)
        }
        // Undo and redo cancel, including the history between them. Measure later edits
        // from what the editor actually showed, which may have lost another editor's text.
        before = asStored(steps[i]!.value)
      }
      if (!touched.size || [...touched].some((key) => had.has(key) !== has.has(key))) return
      add(before, asStored(next ?? []), true)

      return {
        changed: edits.length > 0,
        apply: (now: unknown) => edits.reduce<unknown[]>((onto, edit) => applyEdit(edit, onto), Array.isArray(now) ? now : prior),
      }
    },
  }
}
