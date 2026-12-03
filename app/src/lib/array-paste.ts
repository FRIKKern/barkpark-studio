// An array item's "Paste item before" / "Paste item after" (Sanity's item menu), and Cmd/Ctrl+V on a
// focused row (after it): the copied items go in at that place, not at the end as Paste field puts
// them. lib/clipboard.ts transfer() takes the place; Fields.tsx's paste checks the max and the type.

/** Where a row's paste lands: before row `i` is `i`, after it `i + 1`. */
export const pasteAt = (i: number, after: boolean) => i + (after ? 1 : 0)

/** `items` put into `current` before index `at` (the end when `at` is undefined or past it). */
export function insertItems(current: unknown, items: unknown[], at?: number): unknown[] {
  const xs = Array.isArray(current) ? current : []
  const i = at === undefined ? xs.length : Math.max(0, Math.min(at, xs.length))
  return [...xs.slice(0, i), ...items, ...xs.slice(i)]
}
