/**
 * Sanity's navbar tool menu: the tool tabs that do not fit fold into a More menu,
 * the active one stays in the bar. Pure, so the measuring component stays small.
 *
 * `widths` are the tabs' widths (each with its gap), in order; `room` is the width the
 * row may take; `moreWidth` is the More button's; `activeIndex` the open tool's (-1: none).
 * Returns the indexes shown in the bar and the ones in the menu, both in order.
 */
export function fitTools(widths: readonly number[], room: number, moreWidth: number, activeIndex: number): {shown: number[]; folded: number[]} {
  const all = widths.map((_, i) => i)
  if (widths.reduce((sum, w) => sum + w, 0) <= room) return {shown: all, folded: []}
  // Something folds, so the More button takes its place at the end.
  let budget = room - moreWidth
  const active = activeIndex >= 0 && activeIndex < widths.length ? activeIndex : -1
  if (active >= 0) budget -= widths[active]
  const kept = new Set<number>(active >= 0 ? [active] : [])
  for (const i of all) {
    if (i === active) continue
    if (widths[i] > budget) break
    budget -= widths[i]
    kept.add(i)
  }
  return {shown: all.filter((i) => kept.has(i)), folded: all.filter((i) => !kept.has(i))}
}
