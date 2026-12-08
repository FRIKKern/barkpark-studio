// Review changes for an array (J15 widen), as Sanity's array diff: each item marked
// added, removed or moved; unchanged ones kept. Items are matched by `_key` (objects
// and references) or by value (strings, numbers). A matched item whose content differs
// is `changed` (kind 'changed' in place; a moved one keeps 'moved' and gets `changed`).
// revertItem undoes one item's change and leaves the rest as they are.
// Pure: array-diff.test.ts, array-item-changed.test.ts, array-item-revert.test.ts.

import {equal} from './pt-value.ts'

/** `key`: the item's id in both lists, for revertItem. */
export type ItemChange<T> = {item: T; key: string; kind: 'added' | 'removed' | 'moved' | 'changed' | 'kept'; changed?: true}

const keysOf = <T,>(items: T[]) => {
  const seen = new Map<string, number>()
  return items.map((x) => {
    const own = x && typeof x === 'object' && typeof (x as {_key?: unknown})._key === 'string' ? `k:${(x as unknown as {_key: string})._key}` : `v:${JSON.stringify(x)}`
    const n = seen.get(own) ?? 0
    seen.set(own, n + 1)
    return n ? `${own}#${n}` : own
  })
}

/**
 * The after list in order (added, moved or kept), then what was removed.
 * When equally many items can stay, favor matches selected by preferKept.
 */
export function arrayDiff<T>(before: T[], after: T[], preferKept?: (item: T) => boolean): ItemChange<T>[] {
  const b = keysOf(before)
  const a = keysOf(after)
  const inB = new Set(b)
  const inA = new Set(a)
  // Kept items that keep their relative order: the longest common subsequence of the
  // keys both lists hold. Any other kept item moved.
  const kb = b.filter((k) => inA.has(k))
  const ka = a.filter((k) => inB.has(k))
  // One more matched item outweighs all tie-breaking preferences combined.
  const matchScore = preferKept ? kb.length + 1 : 1
  const preferred = preferKept && new Set(b.filter((_, i) => preferKept(before[i]!)))
  const lcs: number[][] = Array.from({length: kb.length + 1}, () => Array(ka.length + 1).fill(0))
  for (let i = kb.length - 1; i >= 0; i--) {
    const keep = matchScore + (preferred?.has(kb[i]!) ? 1 : 0)
    for (let j = ka.length - 1; j >= 0; j--) lcs[i]![j] = kb[i] === ka[j]
      ? lcs[i + 1]![j + 1]! + keep
      : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
  }
  const stay = new Set<string>()
  for (let i = 0, j = 0; i < kb.length && j < ka.length; )
    if (kb[i] === ka[j]) (stay.add(kb[i]!), i++, j++)
    else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) i++
    else j++
  const was = new Map(b.map((k, i) => [k, before[i]]))
  return [
    ...after.map((item, i): ItemChange<T> => {
      const key = a[i]!
      if (!inB.has(key)) return {item, key, kind: 'added'}
      const changed = !equal(was.get(key), item)
      const kind = stay.has(key) ? (changed ? 'changed' : 'kept') : 'moved'
      return changed ? {item, key, kind, changed} : {item, key, kind}
    }),
    ...before.flatMap((item, i): ItemChange<T>[] => (inA.has(b[i]!) ? [] : [{item, key: b[i]!, kind: 'removed'}])),
  ]
}

/**
 * Undo one item's change, as Sanity's per-item revert: an added item goes, a removed or
 * moved one returns right after the item it followed (first if none is left), an edited
 * one gets its earlier content. Every other item stays as it is in `after`.
 * `key`: the item's `_key`, or the key arrayDiff gave it.
 */
export function revertItem<T>(before: T[], after: T[], key: string): T[] {
  const b = keysOf(before)
  const a = keysOf(after)
  const id = [key, `k:${key}`].find((k) => a.includes(k) || b.includes(k))
  if (id === undefined) return after
  const at = a.indexOf(id)
  const was = b.indexOf(id)
  if (was < 0) return after.filter((_, i) => i !== at)
  const moved = arrayDiff(before, after).find((x) => x.key === id)?.kind === 'moved'
  if (at >= 0 && !moved) return after.map((x, i) => (i === at ? before[was]! : x))
  const out = after.filter((_, i) => i !== at)
  const ids = a.filter((_, i) => i !== at)
  const prev = b.slice(0, was).reverse().find((k) => ids.includes(k))
  out.splice(prev === undefined ? 0 : ids.indexOf(prev) + 1, 0, before[was]!)
  return out
}
