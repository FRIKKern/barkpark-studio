import {useRef, type MouseEvent} from 'react'

export function usePickerRetry(refetch: () => unknown, fetchNextPage: () => unknown) {
  const retryPress = useRef<{x: number; y: number; at: number; repeated: boolean} | null>(null)

  // Retry can disappear and Load more can become disabled before the list arrives.
  // The header button stays in the Tab cycle, with the list one Tab away.
  const load = (e: MouseEvent, read: () => unknown) => {
    e.currentTarget.closest('[role="dialog"]')?.querySelector<HTMLButtonElement>('header button')?.focus({preventScroll: true})
    void read()
  }
  const retry = (e: MouseEvent) => {
    if (e.detail > 0) retryPress.current = {x: e.clientX, y: e.clientY, at: e.timeStamp, repeated: false}
    load(e, refetch)
  }
  const guardRetry = (e: MouseEvent) => {
    const press = retryPress.current
    if (!press) return
    // Touch can count both taps as 1. After the second press, allow a new single click
    // but keep guarding a counted triple-click, even if the list was still loading.
    const repeat = e.detail >= 2 || (!press.repeated && e.detail === 1 && e.timeStamp - press.at < 500)
    if (!repeat || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) {
      retryPress.current = null
      return
    }
    press.repeated = true
    if ((e.target as Element).closest('.file-pick, .asset-pick')) e.stopPropagation()
  }
  return {retry, guardRetry, loadMore: (e: MouseEvent) => load(e, fetchNextPage)}
}
