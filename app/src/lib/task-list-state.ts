/**
 * What the Tasks panel's list (and a task's own view) shows (QUALITY F9): a loading row
 * while the first read is in flight, an error with Retry when the read failed, else the
 * rows or the empty state. A failed read never reads as "no tasks". Rows an earlier read
 * returned stay shown when a later read fails, so an open task is not taken away mid-edit.
 * `shown`: how many tasks this list (or view) would draw from what was read.
 */
export type TaskListView = 'loading' | 'error' | 'empty' | 'list'

export function listState({isPending, isError, shown}: {isPending: boolean; isError: boolean; shown: number}): TaskListView {
  if (shown > 0) return 'list'
  if (isError) return 'error'
  if (isPending) return 'loading'
  return 'empty'
}
