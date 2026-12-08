import type {Editor, PatchesEvent, PortableTextBlock, PortableTextTextBlock} from '@portabletext/editor'
import {defineBehavior, effect, forward} from '@portabletext/editor/behaviors'
import {basedOn, isText, keyOf} from './pt-merge.ts'
import {equal, freshItems, remoteBlockPatches, withRemote} from './pt-value.ts'

type Value = PortableTextBlock[]
type Gap = {split: string[]; unsplit?: string[]}
type Redo = {
  split: unknown[]
  unsplit: unknown[]
  affected: Set<string | undefined>
  gaps: Map<string, Gap>
  splitOrder: (string | undefined)[]
  unsplitOrder: (string | undefined)[]
}
type Undo = {recovered: unknown[]; omitted: string[]; redo?: Redo}
type Paste = {from: Value; to: Value; added: string[]; removed: string[]; touched: Set<string>; undo?: Undo}
type Step = {before: Value; native: Value; nativeEmpty: boolean; recovered: Value; current: unknown[]; paste: Paste; undoing: boolean; omitted: string[]; replay: Edit}
type AsStored = (value: Value) => unknown[]
type Storage = {base: unknown; now: unknown; asStored: AsStored}
type Edit = (onto: unknown[]) => unknown[]

function newKeys(from: Value, to: Value): string[] {
  const had = new Set(from.map((b) => b._key))
  return to.filter((b) => !had.has(b._key)).map((b) => b._key).sort()
}

function deletedBlocks(paste: Paste, current: unknown[]) {
  const present = new Set(current.map(keyOf))
  return [...paste.touched].filter((key) => !present.has(key))
}

/** Keep collaborator paragraphs inside the split out of the text merge. */
function collaboratorGaps(paste: Paste, current: unknown[], omitted: string[], affected: Set<string | undefined>) {
  const gaps = new Map<string, Gap>()
  const split = paste.to.map((block) => block._key)
  const indices = new Map(split.map((key, i) => [key, i]))
  const unsplitKeys = new Set(paste.from.map(keyOf))
  let origins: ReturnType<typeof basedOn> | undefined
  const remember = (keys: string[], right: number) => {
    if (!keys.length) return
    const following = split.slice(right)
    let restored: string[] | undefined
    for (const key of keys) {
      // Existing paragraphs already have a position when the split collapses.
      if (unsplitKeys.has(key)) gaps.set(key, {split: following})
      else {
        const sources = origins ??= basedOn(paste.from, paste.to)
        restored ??= following.flatMap((key) => [...(sources.get(key) ?? []), ...(unsplitKeys.has(key) ? [key] : [])])
        gaps.set(key, {split: following, unsplit: restored})
      }
    }
  }
  let left = -1
  let replacements: string[] = []
  const replacementsBefore = (right: number) => {
    if (replacements.length && split.slice(left + 1, right).some((key) => omitted.includes(key))) remember(replacements, right)
    replacements = []
    left = right
  }
  let between: string[] | undefined
  for (const block of current) {
    const key = keyOf(block)
    if (!key) continue
    const at = indices.get(key)
    if (at !== undefined) replacementsBefore(at)
    else if (!unsplitKeys.has(key)) replacements.push(key)
    if (at !== undefined && paste.touched.has(key)) {
      if (between) remember(between, at)
      between = []
    } else if (!affected.has(key)) between?.push(key)
  }
  replacementsBefore(split.length)
  return gaps
}

/** Place history's blocks at the live split, then seat collaborators in their recorded gaps. */
function placeSplit(onto: unknown[], blocks: unknown[], affected: Set<string | undefined>, gaps: Map<string, Gap>, side: keyof Gap, order = onto.map(keyOf)) {
  const gap = (key: string | undefined) => gaps.get(key ?? '')?.[side]
  const anchors = new Map(onto.map((block, index) => [keyOf(block), index]))
  const positions = blocks.map((block) => anchors.get(keyOf(block)))
  const nextAnchor = [...positions]
  for (let i = nextAnchor.length - 2; i >= 0; i--) nextAnchor[i] ??= nextAnchor[i + 1]
  const slots = new Map<number, unknown[]>()
  const firstSplit = order.findIndex((key) => affected.has(key))
  const following = order.slice(firstSplit + 1).find((key) => anchors.has(key) && !affected.has(key) && !gap(key))
  const fallback = onto.findIndex((block) => affected.has(keyOf(block)))
  let after: number | undefined
  for (const [i, block] of blocks.entries()) {
    const at = positions[i]
    const slot = nextAnchor[i] ?? after ?? (fallback >= 0 ? fallback : anchors.get(following) ?? onto.length)
    const items = slots.get(slot)
    if (items) items.push(block)
    else slots.set(slot, [block])
    after = at === undefined ? slot : at + 1
  }
  const placed = onto.flatMap((block, index) => [
    ...(slots.get(index) ?? []),
    ...(affected.has(keyOf(block)) || gap(keyOf(block)) ? [] : [block]),
  ])
  placed.push(...(slots.get(onto.length) ?? []))
  if (!gaps.size) return placed
  const placedIndices = new Map(placed.map((block, index) => [keyOf(block), index]))
  const retainedGaps = onto.flatMap((block) => {
    const key = keyOf(block)
    const at = placedIndices.get(key)
    return key && gaps.has(key) && at !== undefined ? [at] : []
  })
  const gapSlots = new Map<number, unknown[]>()
  let lower = 0
  let nextRetained = 0
  for (const block of onto) {
    const key = keyOf(block)
    if (!key || !gaps.has(key)) continue
    const retained = placedIndices.get(key)
    if (retained !== undefined) {
      lower = retained + 1
      nextRetained++
      continue
    }
    const target = gap(key)?.map((anchor) => placedIndices.get(anchor)).find((at) => at !== undefined) ?? placed.length
    // On undo, keep new gap paragraphs in order around the existing ones that stayed put.
    const slot = side === 'unsplit' ? Math.max(lower, Math.min(target, retainedGaps[nextRetained] ?? placed.length)) : target
    const items = gapSlots.get(slot)
    if (items) items.push(block)
    else gapSlots.set(slot, [block])
    lower = slot
  }
  return [...placed.flatMap((block, index) => [...(gapSlots.get(index) ?? []), block]), ...(gapSlots.get(placed.length) ?? [])]
}

/** Keep an original paragraph's identity if only its later fragments survived. */
function withMissingAnchors(split: unknown[], live: unknown[], originalKeys: Set<string | undefined>) {
  const aligned = [...live]
  let right = aligned.length
  for (let i = split.length - 1; i >= 0; i--) {
    const block = split[i]
    const key = keyOf(block)
    const at = aligned.findIndex((item) => keyOf(item) === key)
    if (at >= 0) right = at
    else if (originalKeys.has(key) && isText(block)) aligned.splice(right, 0, {...block, children: [], markDefs: []})
  }
  return aligned
}

function undoPaste(paste: Paste, onto: unknown[], asStored: AsStored): Undo {
  const omitted = deletedBlocks(paste, onto)
  if (omitted.length === paste.touched.size) return {recovered: onto, omitted, redo: undefined}

  const affected = new Set<string | undefined>([...paste.touched, ...paste.removed])
  const live = onto.filter((block) => paste.touched.has(keyOf(block) ?? ''))
  const original = asStored(paste.from.filter((block) => affected.has(block._key)))
  const split = asStored(paste.to.filter((block) => paste.touched.has(block._key) && (!omitted.includes(block._key) || isText(block))))
  const originalKeys = new Set(original.map(keyOf))
  const unsplit = freshItems(split, original, withMissingAnchors(split, live, originalKeys))
  for (const block of unsplit) affected.add(keyOf(block))
  const gaps = collaboratorGaps(paste, onto, omitted, affected)
  const recovered = placeSplit(onto, unsplit, affected, gaps, 'unsplit')
  // Save the actual inverse, including empty paragraphs and surviving joins.
  const redo = {split: live, unsplit, affected, gaps, splitOrder: onto.map(keyOf), unsplitOrder: recovered.map(keyOf)}
  return {recovered, omitted, redo}
}

/** Keep the longest common subsequence of two orders of the same unique keys. */
export function stableRedoKeys(candidates: string[], live: string[], ordinary: (key: string) => boolean): string[] {
  const n = candidates.length
  if (!n || equal(candidates, live)) return candidates

  // Reverse the ranks so a Fenwick prefix covers the candidate keys after this one.
  // Walking live backward gives the best score beginning at each live key.
  const ranks = new Map(candidates.map((key, i) => [key, n - i]))
  const tree = new Float64Array(n + 1)
  const scores = new Float64Array(n)
  // One more kept key outweighs any number of ordinary keys.
  const matchScore = n + 1
  let best = 0
  for (let i = n - 1; i >= 0; i--) {
    const key = live[i]!
    const rank = ranks.get(key)!
    let suffix = 0
    for (let j = rank - 1; j > 0; j -= j & -j) suffix = Math.max(suffix, tree[j]!)
    const score = suffix + matchScore + Number(ordinary(key))
    scores[i] = score
    for (let j = rank; j <= n; j += j & -j) tree[j] = Math.max(tree[j]!, score)
    best = Math.max(best, score)
  }

  // Take the earliest possible key in live order when both scores tie.
  const stable: string[] = []
  let previousRank = n + 1
  for (const [i, key] of live.entries()) {
    const rank = ranks.get(key)!
    if (rank >= previousRank || scores[i] !== best) continue
    stable.push(key)
    previousRank = rank
    best -= matchScore + Number(ordinary(key))
  }
  return stable
}

function redoGaps(redo: Redo, indices: Map<string | undefined, number>) {
  if (!redo.gaps.size) return redo.gaps
  const prior = new Map(redo.unsplitOrder.map((key, index) => [key, index]))
  const liveOrder = (a: string, b: string) => indices.get(a)! - indices.get(b)!
  const sameSide = (key: string, anchor: string) => (prior.get(anchor)! < prior.get(key)!) === (liveOrder(anchor, key) < 0)
  const present = redo.unsplitOrder.filter((key): key is string => !!key && indices.has(key))
  const splitAnchors = present.filter((key) => redo.affected.has(key))
  // A paragraph that crossed a restored block is outside its former gaps.
  const candidates = present.filter((key) => !redo.affected.has(key) && splitAnchors.every((anchor) => sameSide(key, anchor)))
  const live = [...candidates].sort(liveOrder)
  const ordinary = (key: string) => !redo.gaps.has(key)
  // Snapshots make [Before, Next] -> [Next, Before] equally plausible as a move
  // of either paragraph. The same ambiguity holds for [Before, Other, Next, Last]
  // -> [Next, Last, Before, Other]. Keeping the ordinary anchors Next and Last
  // in these ties lets redo respect moving the gap paragraphs to the end.
  const stable = stableRedoKeys(candidates, live, ordinary)
  const anchors = stable.filter(ordinary)
  const saved = candidates.filter((key) => redo.gaps.has(key) && anchors.every((anchor) => sameSide(key, anchor)))
  // Redistribute slots only when collaborators reordered the gap paragraphs during undo.
  return new Map([...saved].sort(liveOrder).map((key, index) => [key, redo.gaps.get(saved[index]!)!]))
}

function redoPaste(redo: Redo | undefined, onto: unknown[]) {
  if (!redo) return onto
  const indices = new Map(onto.map((block, index) => [keyOf(block), index]))
  // The replay includes text from the restored paragraphs. If one was deleted
  // after undo, the split no longer has a live text base to replay against.
  if (redo.unsplit.some((block) => isText(block) && !indices.has(keyOf(block)))) return onto
  const gaps = redoGaps(redo, indices)
  const affected = new Set(redo.affected)
  const live = onto.filter((block) => affected.has(keyOf(block)))
  const split = equal(live, redo.unsplit) ? redo.split : freshItems(redo.unsplit, redo.split, live)
  for (const block of split) affected.add(keyOf(block))
  return placeSplit(onto, split, affected, gaps, 'split', redo.splitOrder)
}

function pasteWithDeletedBlocks(pastes: Iterable<Paste>, undoing: boolean, split: Value, added: string[], removed: string[]) {
  if (!added.length) return
  const present = new Set(split.map(keyOf))
  // Native history skips blocks that a collaborator deleted. The remaining
  // inserted keys still identify the paste, along with any blocks it replaced.
  for (const paste of pastes) {
    if (!equal(paste.removed, removed)) continue
    const expected = paste.added.filter((key) => undoing ? present.has(key) : !paste.undo?.omitted.includes(key))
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
    const removedByRedo = [...paste.removed, ...omitted.filter((key) => paste.from.some((block) => block._key === key))]
    const [inserted, deleted] = undoing ? [removedByRedo, paste.added] : [paste.added.filter((key) => !omitted.includes(key)), removedByRedo]
    const paired = pairs.get(i)
    if (paired !== undefined) i = paired
    // An unsaved paste and its undo belong to the ordinary edit around these steps.
    const missing = undoing ? !deleted.some((key) => had.has(key)) : deleted.some((key) => !had.has(key))
    if ((undoing ? paste.removed : inserted).some((key) => had.has(key)) || missing) continue

    handled = true
    add(before, asStored(start))
    if (paired === undefined) {
      for (const key of inserted) had.add(key)
      for (const key of deleted) had.delete(key)
      // Reuse the exact restored blocks when storage hasn't advanced. Otherwise
      // replay the paste's inverse against the newer value before merging later edits.
      edits.push((onto) => equal(onto, step.current) ? asStored(step.recovered) : step.replay(onto))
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
        const prior = new Map(from.map((block) => [block._key, block]))
        const touched = new Set(to.filter((block) => !equal(prior.get(block._key), block)).map((block) => block._key))
        pastes.set(JSON.stringify([added, removed]), {from, to, added, removed, touched})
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
        // Normalizing a field emptied by native undo creates an unmarked span with fresh keys.
        const placeholder = undoing && native.length === 1 && native[0]!
        const empty = !!placeholder && !before.some((b) => b._key === placeholder._key) &&
          isText(placeholder) && placeholder.children.length === 1 && placeholder.children[0]!.text === '' &&
          ![...pastes.values()].some((p) => p.from.some((b) => b._key === placeholder._key))
        const added = newKeys(unsplit, split)
        const removed = empty ? [] : newKeys(split, unsplit)
        const paste = pastes.get(JSON.stringify([added, removed]))
          ?? pasteWithDeletedBlocks(pastes.values(), undoing, split, added, removed)
        if (!paste) return
        const {base, now, asStored} = storage()
        const storedBefore = asStored(before)
        // An unchanged editor snapshot has no edits to apply over the cache's newer order.
        const current = changes(pending, base, before, asStored)?.apply(now) ??
          (Array.isArray(now) && equal(base, storedBefore) ? now : freshItems(base, storedBefore, now))
        const undo = undoing ? undoPaste(paste, current, asStored) : undefined
        if (undo) paste.undo = undo
        const {redo, omitted = []} = paste.undo ?? {}
        const replay: Edit = undo ? (onto) => {
          const saved = undoPaste(paste, onto, asStored)
          // If the cache advanced during the save, redo must use the delta we saved.
          if (paste.undo === undo) Object.assign(undo, {redo: saved.redo, omitted: saved.omitted})
          return saved.recovered
        } : (onto) => redoPaste(redo, onto)
        const recovered = (undo?.recovered ?? replay(current)) as Value
        const step = {before, native, nativeEmpty: empty || !native.length, recovered, current, paste, undoing, omitted, replay}
        pending.push(step)

        // Native history advances the undo/redo stack. Reconcile its value in the same
        // editor event, before a subsequent keystroke or paste can act on missing text.
        // A patch frame updates the model without adding another step to native history.
        if (!equal(native, recovered)) {
          const patches = remoteBlockPatches(native, recovered, native)
          // Keyed patches need a shared anchor and cannot reorder retained blocks.
          const frame = equal(withRemote(native, patches, true), recovered)
            ? patches : [{type: 'set', path: [], value: recovered, origin: 'remote'}]
          const update: PatchesEvent = {type: 'patches', patches: frame as never, snapshot: recovered, reconcileHistory: true}
          editor.send(update)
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
      // A mutation with only the undo still carries native's value. The editor can emit
      // undefined for its empty placeholder, and the recovery patches are silent.
      if (!step) return next
      const live = value()
      if (step.nativeEmpty && !next?.length) return equal(live, step.recovered) ? step.recovered : next
      if (equal(next, step.native) && !equal(next, live)) return step.recovered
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
