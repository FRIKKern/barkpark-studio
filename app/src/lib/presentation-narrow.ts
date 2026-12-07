/**
 * J59: under 900 px Presentation shows one panel at a time (components/Presentation.tsx),
 * the page or the document. What each event does to the shown tab lives here.
 */
export type NarrowTab = 'preview' | 'content'

export const NARROW_TABS: readonly NarrowTab[] = ['preview', 'content']

export type NarrowEvent =
  /** A tab was clicked. */
  | {type: 'click'; tab: NarrowTab}
  /** A key on the focused tab (the tablist's arrows, Home, End). */
  | {type: 'key'; key: string}
  /** A click on an outlined value, or a change made on the page, opened a pane. */
  | {type: 'open pane'}

/** The tab shown after an event; the same tab when the event doesn't move it. */
export function narrowTabAfter(tab: NarrowTab, event: NarrowEvent): NarrowTab {
  if (event.type === 'click') return event.tab
  // The field opened in the document panel: show it, or the tap seems to do nothing.
  if (event.type === 'open pane') return 'content'
  const at = NARROW_TABS.indexOf(tab)
  const n = NARROW_TABS.length
  if (event.key === 'ArrowRight') return NARROW_TABS[(at + 1) % n]
  if (event.key === 'ArrowLeft') return NARROW_TABS[(at - 1 + n) % n]
  if (event.key === 'Home') return NARROW_TABS[0]
  if (event.key === 'End') return NARROW_TABS[n - 1]
  return tab
}
