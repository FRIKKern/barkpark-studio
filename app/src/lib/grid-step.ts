// The Media tool's tile grid as one Tab stop: the arrow keys move between tiles, a row at a
// time for Up/Down, Home/End jump to the first and last tile. No wrap, as a grid's edges are walls.

/** Where a key moves in a grid of `count` tiles, `columns` to a row, from `index`; undefined for a key the grid does not take. */
export function gridStep(index: number, count: number, columns: number, key: string): number | undefined {
  if (count < 1) return undefined
  const cols = Math.max(1, Math.floor(columns))
  const at = Math.min(Math.max(index, 0), count - 1)
  const last = count - 1
  if (key === 'Home') return 0
  if (key === 'End') return last
  if (key === 'ArrowRight') return Math.min(at + 1, last)
  if (key === 'ArrowLeft') return Math.max(at - 1, 0)
  if (key === 'ArrowUp') return at - cols >= 0 ? at - cols : at
  // Down from above the short last row's gap lands on its last tile.
  if (key === 'ArrowDown') return Math.floor(at / cols) < Math.floor(last / cols) ? Math.min(at + cols, last) : at
  return undefined
}

/** How many columns a computed `grid-template-columns` holds ("150px 150px 150px" → 3); 1 for none. */
export const gridColumns = (template: string) => (template === 'none' ? 1 : template.trim().split(/\s+/).filter(Boolean).length || 1)

/** A tile's tabIndex: only the grid's current tile is a Tab stop; with none yet, the first. */
export const gridStop = (index: number, current: number, count: number) => (index === Math.min(Math.max(current, 0), count - 1) ? 0 : -1)

type GridKeyEvent = {key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; currentTarget: HTMLElement; preventDefault(): void}

/** The grid's onKeyDown: focus the tile the key moves to (its columns read from the grid's computed style). */
export function onGridKey(e: GridKeyEvent, tile = '.media-tile') {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  const tiles = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(tile))
  const doc = e.currentTarget.ownerDocument
  const from = tiles.indexOf(doc.activeElement as HTMLElement)
  if (from < 0) return
  const columns = gridColumns(doc.defaultView?.getComputedStyle(e.currentTarget).gridTemplateColumns ?? 'none')
  const to = gridStep(from, tiles.length, columns, e.key)
  if (to === undefined) return
  e.preventDefault()
  if (to !== from) tiles[to]!.focus()
}
