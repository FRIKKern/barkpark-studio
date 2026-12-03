// Vision's split panes, as Sanity's: the divider between the query column and the result
// sets the column's width, the one between Query and Params the query editor's height.
// Both are kept in this browser next to Vision's other settings; none set (or one that is
// not a number) leaves the column at its default size.

export type VisionLayout = {queryWidth?: number; queryHeight?: number}

export const LAYOUT_KEY = 'bp-vision-layout'
/** The query column and the result each keep at least this width. */
export const QUERY_MIN_WIDTH = 240
export const RESULT_MIN_WIDTH = 240
/** Query and Params each keep at least this height. */
export const EDITOR_MIN_HEIGHT = 80
/** An arrow key moves a divider this far. */
export const LAYOUT_STEP = 16

/** A size in [min, max], whole pixels; when there is no room for both, min wins. */
export const clampSize = (size: number, min: number, max: number) => Math.round(Math.max(min, Math.min(size, max)))

const size = (v: unknown, min: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min ? Math.round(v) : undefined)

/** The kept layout; anything not a sensible size (a string, NaN, below its minimum, bad JSON) is the default. */
export function parseLayout(raw: string | null | undefined): VisionLayout {
  let v: unknown
  try {
    v = JSON.parse(raw ?? 'null')
  } catch {
    return {}
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const o = v as Record<string, unknown>
  const out: VisionLayout = {}
  const w = size(o.queryWidth, QUERY_MIN_WIDTH)
  const h = size(o.queryHeight, EDITOR_MIN_HEIGHT)
  if (w !== undefined) out.queryWidth = w
  if (h !== undefined) out.queryHeight = h
  return out
}
