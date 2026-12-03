// The tab keyboard pattern, as Sanity UI's TabList: the row is one Tab stop (the shown tab),
// Left/Right move along it and wrap, Home/End jump to the ends, and the tab moved to is shown.

/** Where a key moves in a row of `count` tabs from `index`; undefined for a key the row does not take. */
export function tabStep(index: number, count: number, key: string): number | undefined {
  if (count < 1) return undefined
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === 'ArrowRight') return index < 0 ? 0 : (index + 1) % count
  if (key === 'ArrowLeft') return index < 0 ? count - 1 : (index - 1 + count) % count
  return undefined
}

/** A tab's tabIndex: the shown tab is the row's one Tab stop; with none shown, the first. */
export const tabStop = (index: number, shown: number) => (index === (shown < 0 ? 0 : shown) ? 0 : -1)

type TabKeyEvent = {key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; currentTarget: HTMLElement; preventDefault(): void}

/** A tablist's onKeyDown: focus the tab the key moves to and click it, so it shows as a click would. */
export function onTabListKey(e: TabKeyEvent) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role=tab]:not(:disabled)'))
  const at = tabs.indexOf(e.currentTarget.ownerDocument.activeElement as HTMLElement)
  if (at < 0) return
  const to = tabStep(at, tabs.length, e.key)
  if (to === undefined) return
  e.preventDefault()
  if (to === at) return
  tabs[to]!.focus()
  tabs[to]!.click()
}
