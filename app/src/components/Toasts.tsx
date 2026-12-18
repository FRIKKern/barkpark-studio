import {useSyncExternalStore, type CSSProperties, type ReactNode} from 'react'
import {Close} from './icons'
import {useLocale, useT, type Locale, type T} from '../lib/i18n'
import {messageText, type LocalizedMessage} from '../lib/localized-message'
import {toastTimers} from '../lib/toast-timer'

// Sanity-style toasts, bottom right: a title, a line of detail, gone after a few
// seconds. `toast()` works from anywhere; <ToastHost/> sits once in the root layout.
// A timed toast stays while held: pointer on it, focus in it, its Details open (WCAG 2.2.1).

/** A title may carry markup (Sanity bolds the document's name: "<b>Post</b> was published").
 *  `details`: the server's reason behind a collapsed "Details", as Sanity's failed-operation toast. */
type Toast = {id: number; title: ReactNode | ((t: T, locale: Locale) => string); description?: LocalizedMessage; details?: string; tone: 'critical' | 'caution' | 'positive' | 'default'; key?: string; ms?: number; paused?: boolean; /** A description that may run long (a bulk run's every failure): it scrolls inside the toast, and takes focus to scroll by keyboard. */ scroll?: boolean}

let toasts: Toast[] = []
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
let next = 1

const timers = toastTimers((id) => drop(id))
const drop = (id: number) => {
  timers.clear(id)
  toasts = toasts.filter((x) => x.id !== id)
  emit()
}
/** Holds a timed toast for a reason, or lets go; its time bar stops with it (`data-paused`). */
const hold = (id: number, why: 'hover' | 'focus' | 'details', on: boolean) => {
  if (on) timers.pause(id, why)
  else timers.resume(id, why)
  const paused = timers.paused(id)
  if (!toasts.some((x) => x.id === id && !!x.paused !== paused)) return
  toasts = toasts.map((x) => (x.id === id ? {...x, paused} : x))
  emit()
}

/**
 * `key`: Sanity's toast id; showing it again replaces the one on screen (never two alike).
 * A plain-text toast keys itself by its words, so the same message twice (Copy URL pressed
 * again) is one toast, as Sanity's. Up 5 s, Sanity's default.
 */
export function toast(t: Omit<Toast, 'id' | 'tone' | 'paused'> & {tone?: Toast['tone']}, ms = 5000) {
  const key = t.key ?? (typeof t.title === 'string' && typeof t.description !== 'function' ? `text:${t.tone ?? 'default'}:${t.title}:${t.description ?? ''}:${t.details ?? ''}` : undefined)
  if (key) t = {...t, key}
  const same = key ? toasts.find((x) => x.key === key) : undefined
  if (same) drop(same.id)
  const id = next++
  toasts = [...toasts, {tone: 'default', ...t, id, ms}]
  emit()
  timers.start(id, ms)
}

const stuck = new Map<string, number>()
/** A toast that stays until taken down with `null` ("Trying to connect…"). */
export function stickyToast(key: string, t: (Omit<Toast, 'id' | 'tone' | 'paused'> & {tone?: Toast['tone']}) | null) {
  const old = stuck.get(key)
  if (old) toasts = toasts.filter((x) => x.id !== old)
  stuck.delete(key)
  if (t) {
    const id = next++
    stuck.set(key, id)
    toasts = [...toasts, {tone: 'default', ...t, id}]
  }
  emit()
}

const none: Toast[] = []
export function ToastHost() {
  const t = useT()
  const locale = useLocale()
  const list = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => toasts,
    // The server drew none: a toast raised before hydration (a file dropped on a field while the page
    // loads, DocEditors.tsx guardDrops) shows once hydrated, and never makes the page re-render from scratch.
    () => none,
  )
  return (
    // Each toast is its own live region (status, or alert when critical), as Sanity's one
    // role=alert: a live container around them made some readers say a toast twice.
    <div className="toasts">
      {list.map((x) => {
        const title = typeof x.title === 'function' ? x.title(t, locale) : x.title
        return (
          <div
            key={x.id}
            className="toast"
            data-tone={x.tone}
            data-timed={x.ms ? '' : undefined}
            data-paused={x.paused ? '' : undefined}
            style={x.ms ? ({'--toast-ms': `${x.ms}ms`} as CSSProperties) : undefined}
            role={x.tone === 'critical' ? 'alert' : 'status'}
            onPointerEnter={() => hold(x.id, 'hover', true)}
            onPointerLeave={() => hold(x.id, 'hover', false)}
            onFocus={() => hold(x.id, 'focus', true)}
            // Focus moving between the toast's own controls (Details to Close) still holds it.
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hold(x.id, 'focus', false)
            }}
          >
            {typeof title === 'string' ? <strong>{title}</strong> : <span className="toast-title">{title}</span>}
            {x.description &&
              (x.scroll ? (
                // Focusable so a keyboard can scroll it; focus in it holds the toast too.
                <span className="toast-scroll" tabIndex={0}>
                  {messageText(x.description, t)}
                </span>
              ) : (
                <span>{messageText(x.description, t)}</span>
              ))}
            {x.details && (
              <details className="toast-details" onToggle={(e) => hold(x.id, 'details', e.currentTarget.open)}>
                <summary>{t('Details')}</summary>
                {x.details}
              </details>
            )}
            {/* Sanity's toasts are closable. */}
            <button type="button" className="icon-btn toast-close" aria-label={t('Close')} onClick={() => drop(x.id)}>
              <Close />
            </button>
          </div>
        )
      })}
    </div>
  )
}
