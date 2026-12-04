// Sanity's date and time formats (moment tokens) for the date and datetime inputs:
// options.dateFormat (default YYYY-MM-DD) and options.timeFormat (default HH:mm).
// Only the tokens a date or a time of day needs; anything else, and [bracketed] text, is literal.

// Longest first, so 'MMMM Do' is a full month and an ordinal day, not MMM + M + D + a literal o.
const TOKENS = /\[[^\]]*\]|YYYY|YY|MMMM|MMM|MM|M|Do|DD|D|dddd|ddd|HH|H|hh|h|mm|m|A|a/g
// MMMM/MMM: the month's English name, full or short, as Sanity's schedule dialog writes it (Oct 16, 2026).
// dddd/ddd: the weekday's. Do: the day with its English ordinal (4th).
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHS = MONTH_NAMES.map((n) => n.slice(0, 3))
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const ordinal = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'))
/** Index of `v` among `names`, by full or three-letter name in any case; -1 if neither. */
const named = (names: string[], v: string) => names.findIndex((n) => [n, n.slice(0, 3)].some((x) => x.toLowerCase() === v.toLowerCase()))
const weekday = (y: number, mo: number, d: number) => new Date(Date.UTC(y, mo - 1, d)).getUTCDay()
const pad = (n: number, w = 2) => String(n).padStart(w, '0')

/** A wall-clock time: the fields a clock and calendar show (month 1-12), in no zone of its own. */
export type Wall = {year: number; month: number; day: number; hour: number; minute: number}

/** `d` (local time) in `format`. */
export const formatDate = (d: Date, format: string): string =>
  formatWall({year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes()}, format)

/** A wall time in `format` (lib/field-zone: a time in a zone that is not this computer's). */
export function formatWall(w: Wall, format: string): string {
  const h12 = w.hour % 12 || 12
  const wd = DAYS[weekday(w.year, w.month, w.day)]!
  const parts: Record<string, string> = {
    YYYY: String(w.year), YY: pad(w.year % 100), MMMM: MONTH_NAMES[w.month - 1]!, MMM: MONTHS[w.month - 1]!, MM: pad(w.month), M: String(w.month),
    Do: ordinal(w.day), DD: pad(w.day), D: String(w.day), dddd: wd, ddd: wd.slice(0, 3), HH: pad(w.hour), H: String(w.hour), hh: pad(h12), h: String(h12),
    mm: pad(w.minute), m: String(w.minute), A: w.hour < 12 ? 'AM' : 'PM', a: w.hour < 12 ? 'am' : 'pm',
  }
  return format.replace(TOKENS, (t) => (t.startsWith('[') ? t.slice(1, -1) : parts[t]!))
}

/** `text` read in `format` (local time); undefined if it isn't one, or names a day that doesn't exist. */
export function parseDate(text: string, format: string): Date | undefined {
  const w = parseWall(text, format)
  return w && new Date(w.year, w.month - 1, w.day, w.hour, w.minute)
}

/** `text` read in `format` as a wall time, in no zone; undefined if it isn't one, or names a day or time that doesn't exist. */
export function parseWall(text: string, format: string): Wall | undefined {
  const fields: string[] = []
  const source = format.replace(/[.*+?^${}()|\\]/g, '\\$&').replace(/\\\[[^\]]*\]|\[[^\]]*\]|YYYY|YY|MMMM|MMM|MM|M|Do|DD|D|dddd|ddd|HH|H|hh|h|mm|m|A|a/g, (t) => {
    if (t.startsWith('[') || t.startsWith('\\[')) return t.replace(/^\\?\[|\]$/g, '').replace(/[.*+?^${}()|\\]/g, '\\$&')
    fields.push(t)
    if (t === 'Do') return '(\\d{1,2})(?:st|nd|rd|th)'
    if (t === 'MMMM' || t === 'dddd') return '([A-Za-z]+)'
    return t === 'YYYY' ? '(\\d{4})' : t === 'MMM' || t === 'ddd' ? '([A-Za-z]{3})' : t === 'A' || t === 'a' ? '([AaPp][Mm])' : '(\\d{1,2})'
  })
  const m = new RegExp(`^\\s*${source}\\s*$`).exec(text)
  if (!m) return undefined
  let y = 1970, mo = 1, d = 1, h = 0, mi = 0, pm: boolean | undefined, wd: number | undefined
  fields.forEach((f, i) => {
    const v = m[i + 1]!
    const n = Number(v)
    if (f === 'YYYY') y = n
    // moment's two-digit year, as Sanity reads it: 69-99 is the 1900s, 00-68 the 2000s.
    else if (f === 'YY') y = n > 68 ? 1900 + n : 2000 + n
    else if (f === 'MMMM' || f === 'MMM') mo = named(MONTH_NAMES, v) + 1
    else if (f === 'MM' || f === 'M') mo = n
    else if (f === 'Do' || f === 'DD' || f === 'D') d = n
    else if (f === 'dddd' || f === 'ddd') wd = named(DAYS, v)
    else if (f === 'HH' || f === 'H' || f === 'hh' || f === 'h') h = n
    else if (f === 'mm' || f === 'm') mi = n
    else pm = /p/i.test(v)
  })
  // A 12-hour clock reads 1-12: '13:30 PM' or '0:30 AM' is refused, not stored as 13:30 or 00:30.
  if (pm !== undefined) {
    if (h < 1 || h > 12) return undefined
    h = (h % 12) + (pm ? 12 : 0)
  }
  // Read in UTC, which skips no hour: only the calendar can refuse (31 April, 29 February 2027).
  const day = new Date(Date.UTC(y, mo - 1, d))
  // A weekday is checked against the date, as moment does: 'Monday 4. October 2026' is refused.
  // With no year in the format there is no date to check it against, so it is ignored.
  if (wd !== undefined && (fields.includes('YYYY') || fields.includes('YY')) && wd !== day.getUTCDay()) return undefined
  return day.getUTCMonth() === mo - 1 && day.getUTCDate() === d && h < 24 && mi < 60 ? {year: y, month: mo, day: d, hour: h, minute: mi} : undefined
}

/** `d` down to the time step's grid (minutes), as Sanity's enforceTimeStep: every value a
 *  datetime input writes, typed or picked (15: 09:07 → 09:00). No step, or 1, keeps the minute. */
export function onTimeStep(d: Date, step = 1): Date {
  const over = step > 1 ? d.getMinutes() % step : 0
  if (!over) return d
  const out = new Date(d)
  out.setMinutes(d.getMinutes() - over)
  return out
}
