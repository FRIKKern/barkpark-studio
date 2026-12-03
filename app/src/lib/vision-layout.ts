// Vision's two dividers (Sanity's split panes): the query column's width beside the result,
// and the query editor's height over Params. A size not set is the stylesheet's default.
export type VisionLayout = {width?: number; height?: number}

/** Kept in the browser next to Vision's other settings (`bp-vision`, `bp-vision-saved`). */
export const LAYOUT_KEY = 'bp-vision-layout'
export const QUERY_MIN_WIDTH = 240
export const RESULT_MIN_WIDTH = 240
export const QUERY_MIN_HEIGHT = 64
export const PARAMS_MIN_HEIGHT = 64

// The low bound wins when the room is smaller than both minimums; a room not measured is no cap.
const clamp = (n: number, min: number, max: number) => Math.round(Math.max(min, Math.min(n, Number.isFinite(max) ? max : n)))

/** The query column's width, out of `total` px shared with the result. */
export const clampWidth = (width: number, total: number) => clamp(width, QUERY_MIN_WIDTH, total - RESULT_MIN_WIDTH)

/** The query editor's height, out of `total` px shared with Params. */
export const clampHeight = (height: number, total: number) => clamp(height, QUERY_MIN_HEIGHT, total - PARAMS_MIN_HEIGHT)

/** What was kept: a size that is not a finite number, or JSON that does not read, is the default. */
export function parseLayout(raw: string | null): VisionLayout {
  let kept: unknown
  try {
    kept = JSON.parse(raw ?? '{}')
  } catch {
    return {}
  }
  if (!kept || typeof kept !== 'object') return {}
  const {width, height} = kept as Record<string, unknown>
  const layout: VisionLayout = {}
  if (typeof width === 'number' && Number.isFinite(width)) layout.width = clamp(width, QUERY_MIN_WIDTH, Infinity)
  if (typeof height === 'number' && Number.isFinite(height)) layout.height = clamp(height, QUERY_MIN_HEIGHT, Infinity)
  return layout
}

/** A kept layout fitted to the room there is now (a smaller window than it was set in). */
export const fitLayout = (layout: VisionLayout, room: {width?: number; height?: number}): VisionLayout => ({
  ...(layout.width !== undefined && {width: room.width === undefined ? layout.width : clampWidth(layout.width, room.width)}),
  ...(layout.height !== undefined && {height: room.height === undefined ? layout.height : clampHeight(layout.height, room.height)}),
})
