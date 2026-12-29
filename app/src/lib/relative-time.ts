// Sanity's relative times (useRelativeTime with `minimal` and `useTemporalPhrase`, as its
// footer, status tips, history and comments use them): up to 10 s "just now" (the caller
// words it), then seconds, minutes, hours, days and weeks through Intl's short phrases, a
// day or a week either way in the long ones ("yesterday", "last week"; nb "i går", "forrige
// uke"), and from a month on the date itself ("Sep 5", with the year when it is another).
// Dates, days, weeks and months are read in `zone` (lib/now.ts useZone: UTC on the server and
// while the page hydrates, the browser's own after), so both sides render the same words.

const rtfs: Record<string, Intl.RelativeTimeFormat> = {}
const dtfs: Record<string, Intl.DateTimeFormat> = {}
const rtf = (tag: string, style: 'short' | 'long') => (rtfs[`${tag}|${style}`] ??= new Intl.RelativeTimeFormat(tag, {style, numeric: 'auto'}))
const dtf = (tag: string, year: boolean, timeZone: string) => (dtfs[`${tag}|${year}|${timeZone}`] ??= new Intl.DateTimeFormat(tag, year ? {month: 'short', day: 'numeric', year: 'numeric', timeZone} : {month: 'short', day: 'numeric', timeZone}))
const partsFmt: Record<string, Intl.DateTimeFormat> = {}
/** [year, month, day, hour, minute, second] of `d` on the wall clock of `timeZone`. */
const wall = (d: Date, timeZone: string) => {
  const p = Object.fromEntries(
    (partsFmt[timeZone] ??= new Intl.DateTimeFormat('en-US', {timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'})).formatToParts(d).map((x) => [x.type, Number(x.value)]),
  )
  return [p.year!, p.month!, p.day!, p.hour!, p.minute!, p.second!]
}

// Map the two local dates to UTC midnights so even a 23- or 25-hour day counts once.
const dayNumber = ([year, month, day]: number[]) => Date.UTC(year!, month! - 1, day!) / 86_400_000

/** Whole calendar months between two wall clocks (date-fns' differenceInMonths). */
function monthsBetween([y1, m1, ...rest1]: number[], [y2, m2, ...rest2]: number[]) {
  const later = rest2.findIndex((v, i) => v !== rest1[i])
  return (y2! - y1!) * 12 + (m2! - m1!) - (later >= 0 && rest2[later]! < rest1[later]! ? 1 : 0)
}

/**
 * The phrase for `iso` seen at `now` in a BCP 47 `tag` (dates on `zone`'s calendar), or null for
 * "just now". Not `minimal` (Sanity's comments): the long phrases ("5 hours ago") and, from a
 * month on, the date with its time ("Sep 5, 2026, 3:45 PM").
 */
export function relativeTime(iso: string, tag: string, now = Date.now(), zone = 'UTC', minimal = true): string | null {
  const then = new Date(iso)
  const s = Math.max(0, (now - then.getTime()) / 1000)
  // NaN (an empty or unreadable date) fails `s > 10` too: no phrase, never Intl on an Invalid Date.
  if (!(s > 10)) return null
  const unit = (count: number, u: Intl.RelativeTimeFormatUnit, longAtOne = false) => rtf(tag, !minimal || (longAtOne && count === 1) ? 'long' : 'short').format(-count, u)
  if (s >= 86_400) {
    const from = wall(then, zone)
    const to = wall(new Date(now), zone)
    if (monthsBetween(from, to) > 0) return minimal ? dtf(tag, from[0] !== to[0], zone).format(then) : dateTime(tag, zone, {month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: 'numeric'}).format(then)
    const days = dayNumber(to) - dayNumber(from)
    if (days >= 7) return unit(Math.floor(days / 7), 'week', true)
    if (days > 0) return unit(days, 'day', true)
  }
  if (s >= 3600) return unit(Math.floor(s / 3600), 'hour')
  if (s >= 60) return unit(Math.floor(s / 60), 'minute')
  return unit(Math.floor(s), 'second')
}

const dts: Record<string, Intl.DateTimeFormat> = {}
/** A cached Intl.DateTimeFormat in `zone`. */
export const dateTime = (tag: string, zone: string, options: Intl.DateTimeFormatOptions) => (dts[`${tag}|${zone}|${JSON.stringify(options)}`] ??= new Intl.DateTimeFormat(tag, {...options, timeZone: zone}))
