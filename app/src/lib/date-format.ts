// Sanity's date and time formats (moment tokens) for the date and datetime inputs:
// options.dateFormat (default YYYY-MM-DD) and options.timeFormat (default HH:mm).
// Only the tokens a date or a time of day needs; anything else, and [bracketed] text, is literal.

// Longest first, in both format and parse: 'MMMM Do' is a full month and an ordinal day, not MMM + M + D + 'o'.
const NAMED = 'dddd|ddd|YYYY|YY|MMMM|MMM|MM|M|DD|Do|D|HH|H|hh|h|mm|m|ss|s|A|a'
const TOKENS = new RegExp(`\\[[^\\]]*\\]|${NAMED}`, 'g')
// MMMM/MMM: the month's English name, full or short, as Sanity's schedule dialog writes it (Oct 16, 2026).
// dddd/ddd: the weekday's, Sunday first.
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHS = MONTH_NAMES.map((n) => n.slice(0, 3))
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
// Do: 1st 2nd 3rd 4th … 11th 12th 13th … 21st 22nd 23rd … 31st.
const ordinal = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
const findName = (names: string[], v: string, len?: number) =>
  names.findIndex((x) => (len ? x.slice(0, len) : x).toLowerCase() === v.toLowerCase())
const pad = (n: number, w = 2) => String(n).padStart(w, '0')

/** A wall-clock time: the fields a clock and calendar show (month 1-12), in no zone of its own; no second is 0. */
export type Wall = {year: number; month: number; day: number; hour: number; minute: number; second?: number}

/** `d` (local time) in `format`. */
export const formatDate = (d: Date, format: string): string =>
  formatWall({year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds()}, format)

/** A wall time in `format` (lib/field-zone: a time in a zone that is not this computer's). */
export function formatWall(w: Wall, format: string): string {
  const h12 = w.hour % 12 || 12
  const weekday = DAY_NAMES[new Date(Date.UTC(w.year, w.month - 1, w.day)).getUTCDay()]!
  const parts: Record<string, string> = {
    YYYY: String(w.year), YY: pad(w.year % 100), MMMM: MONTH_NAMES[w.month - 1]!, MMM: MONTHS[w.month - 1]!, MM: pad(w.month), M: String(w.month),
    DD: pad(w.day), Do: ordinal(w.day), D: String(w.day), dddd: weekday, ddd: weekday.slice(0, 3), HH: pad(w.hour), H: String(w.hour), hh: pad(h12), h: String(h12),
    mm: pad(w.minute), m: String(w.minute), ss: pad(w.second ?? 0), s: String(w.second ?? 0), A: w.hour < 12 ? 'AM' : 'PM', a: w.hour < 12 ? 'am' : 'pm',
  }
  return format.replace(TOKENS, (t) => (t.startsWith('[') ? t.slice(1, -1) : parts[t]!))
}

/** `text` read in `format` (local time); undefined if it isn't one, or names a day that doesn't exist. */
export function parseDate(text: string, format: string): Date | undefined {
  const w = parseWall(text, format)
  return w && new Date(w.year, w.month - 1, w.day, w.hour, w.minute, w.second ?? 0)
}

/** `text` read in `format` as a wall time, in no zone; undefined if it isn't one, or names a day or time that doesn't exist. */
export function parseWall(text: string, format: string): Wall | undefined {
  const fields: string[] = []
  const source = format.replace(/[.*+?^${}()|\\]/g, '\\$&').replace(new RegExp(`\\\\\\[[^\\]]*\\]|\\[[^\\]]*\\]|${NAMED}`, 'g'), (t) => {
    if (t.startsWith('[') || t.startsWith('\\[')) return t.replace(/^\\?\[|\]$/g, '').replace(/[.*+?^${}()|\\]/g, '\\$&')
    fields.push(t)
    if (t === 'YYYY') return '(\\d{4})'
    if (t === 'MMM' || t === 'ddd') return '([A-Za-z]{3})'
    if (t === 'MMMM' || t === 'dddd') return '([A-Za-z]+)'
    if (t === 'Do') return '(\\d{1,2})(?:st|nd|rd|th)'
    return t === 'A' || t === 'a' ? '([AaPp][Mm])' : '(\\d{1,2})'
  })
  const m = new RegExp(`^\\s*${source}\\s*$`).exec(text)
  if (!m) return undefined
  let y = 1970, mo = 1, d = 1, h = 0, mi = 0, s = 0, pm: boolean | undefined, wd: number | undefined
  fields.forEach((f, i) => {
    const v = m[i + 1]!
    const n = Number(v)
    if (f === 'YYYY') y = n
    // moment's two-digit year, as Sanity reads it: 69-99 is the 1900s, 00-68 the 2000s.
    else if (f === 'YY') y = n > 68 ? 1900 + n : 2000 + n
    else if (f === 'MMMM') mo = findName(MONTH_NAMES, v) + 1
    else if (f === 'MMM') mo = findName(MONTH_NAMES, v, 3) + 1
    else if (f === 'MM' || f === 'M') mo = n
    else if (f === 'DD' || f === 'D' || f === 'Do') d = n
    else if (f === 'dddd') wd = findName(DAY_NAMES, v)
    else if (f === 'ddd') wd = findName(DAY_NAMES, v, 3)
    else if (f === 'HH' || f === 'H' || f === 'hh' || f === 'h') h = n
    else if (f === 'mm' || f === 'm') mi = n
    else if (f === 'ss' || f === 's') s = n
    else pm = /p/i.test(v)
  })
  // A 12-hour clock reads 1-12: '13:30 PM' or '0:30 AM' is refused, not stored as 13:30 or 00:30.
  if (pm !== undefined) {
    if (h < 1 || h > 12) return undefined
    h = (h % 12) + (pm ? 12 : 0)
  }
  // Read in UTC, which skips no hour: only the calendar can refuse (31 April, 29 February 2027).
  const day = new Date(Date.UTC(y, mo - 1, d))
  // A weekday must be the date's own: 'Monday 4. October 2026' (a Sunday) is refused, not a silent guess.
  if (wd !== undefined && day.getUTCDay() !== wd) return undefined
  return day.getUTCMonth() === mo - 1 && day.getUTCDate() === d && h < 24 && mi < 60 && s < 60 ? {year: y, month: mo, day: d, hour: h, minute: mi, second: s} : undefined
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
