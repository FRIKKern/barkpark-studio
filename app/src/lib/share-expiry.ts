import {dateTime} from './relative-time.ts'

// J64: a shared preview link lasts 24 hours (lib/preview-links.ts). The share menu says when
// it stops working, under the switch: the date and time in the studio's language and zone,
// then how long is left ("in 23 hours", "in 40 minutes"); once past, that it has stopped.

type Translate = (en: string, vars?: Record<string, string>) => string

const rtfs: Record<string, Intl.RelativeTimeFormat> = {}
const rtf = (tag: string) => (rtfs[tag] ??= new Intl.RelativeTimeFormat(tag, {style: 'long', numeric: 'always'}))

/** "in 23 hours", "in 40 minutes" (whole units left, at least one minute), "in 2 days" past two days. */
export function timeLeft(ms: number, tag: string): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000))
  if (minutes < 60) return rtf(tag).format(minutes, 'minute')
  const hours = Math.floor(minutes / 60)
  return hours < 48 ? rtf(tag).format(hours, 'hour') : rtf(tag).format(Math.floor(hours / 24), 'day')
}

/**
 * The share menu's line for a link that runs out at `expiresAt`, seen at `now`: "The link works
 * until Dec 3, 2026, 3:45 PM (in 23 hours)", or that it has stopped. Null for an unreadable date.
 * `tag` is the studio language's BCP 47 tag, `zone` the time zone the date is read in.
 */
export function linkExpiry(expiresAt: string, t: Translate, tag: string, now = Date.now(), zone = 'UTC'): string | null {
  const at = Date.parse(expiresAt)
  if (Number.isNaN(at)) return null
  if (at <= now) return t('The link has stopped working')
  const when = dateTime(tag, zone, {dateStyle: 'medium', timeStyle: 'short'}).format(at)
  return t('The link works until {when} ({left})', {when, left: timeLeft(at - now, tag)})
}
