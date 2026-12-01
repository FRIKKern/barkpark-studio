import {Suspense, use, useEffect, useState, type ComponentProps} from 'react'
import {useTasksView} from '../lib/tasks-ui'

// Panels that open only on a click (task-c93c87600d95b6da): the tasks sidebar, the
// diagnostics dialog and the search filters. Each is a chunk of its own, so the first
// page doesn't download or parse them. Hovering or focusing what opens one fetches it,
// and so does the first idle moment after the page settles. A loaded chunk draws at
// once: `use` reads a settled promise without suspending (as DocPane.tsx does), so the
// panel never waits on React's Suspense reveal throttle. A chunk that failed (a deploy
// replaced it, a flaky network) is asked for again by the next hover, focus or click;
// a render only reads, so it throws the failure instead of refetching in a loop.
type Loaded<M> = Promise<M> & {status?: string; value?: M; reason?: unknown}
const once = <M,>(load: () => Promise<M>) => {
  let p: Loaded<M> | undefined
  const get = (): Loaded<M> => {
    if (p && p.status !== 'rejected') return p
    const q: Loaded<M> = load().then(
      (m) => (Object.assign(q, {status: 'fulfilled', value: m}), m),
      (e: unknown) => {
        Object.assign(q, {status: 'rejected', reason: e})
        throw e
      },
    )
    return (p = q)
  }
  return Object.assign(get, {read: () => p ?? get()})
}
export const loadTasksPanel = once(() => import('./TasksPanel'))
export const loadDiagnostics = once(() => import('./Diagnostics'))
export const loadSearchFilters = once(() => import('./SearchFilters'))

type Filters = typeof import('./SearchFilters')
export function Diagnostics(props: ComponentProps<typeof import('./Diagnostics').Diagnostics>) {
  const {Diagnostics: D} = use(loadDiagnostics.read())
  return <D {...props} />
}
export function SearchFilters(props: ComponentProps<Filters['SearchFilters']>) {
  const {SearchFilters: F} = use(loadSearchFilters.read())
  return <F {...props} />
}
export function SearchOrdering(props: ComponentProps<Filters['SearchOrdering']>) {
  const {SearchOrdering: O} = use(loadSearchFilters.read())
  return <O {...props} />
}
function Tasks() {
  const {TasksPanel: P} = use(loadTasksPanel.read())
  return <P />
}

/** Fetch every panel when the browser is idle, a moment after the page is up. */
export function usePrefetchPanels() {
  useEffect(() => {
    const idle = (globalThis as {requestIdleCallback?: (f: () => void, o?: {timeout: number}) => number}).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 200))
    const timer = setTimeout(() => idle(() => void Promise.all([loadTasksPanel(), loadDiagnostics(), loadSearchFilters()]).catch(() => {}), {timeout: 5_000}), 1_000)
    return () => clearTimeout(timer)
  }, [])
}

/** The tasks sidebar, mounted once it is opened (or a ?task= link asks for it). */
export function TasksPanel() {
  const open = useTasksView().kind !== 'closed'
  const [wanted, setWanted] = useState(false)
  useEffect(() => {
    if (open || new URL(location.href).searchParams.has('task')) setWanted(true)
  }, [open])
  if (!wanted) return null
  return (
    <Suspense fallback={null}>
      <Tasks />
    </Suspense>
  )
}
