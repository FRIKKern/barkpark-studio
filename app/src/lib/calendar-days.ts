import type {Locale} from './i18n'

// The calendars' week, shared by the Releases month calendar and the date picker: Sunday first
// in English (Sanity's calendar), Monday first in Norwegian, the weekday words from the
// calendar keys in i18n/nb/fields.ts, and a day's button name in the workspace's language.
// `tr` is the locale's translate (lib/i18n's translate bound to it), so this stays plain logic.

type Tr = (key: string) => string
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const tag = (locale: Locale) => (locale === 'nb-NO' ? 'nb-NO' : 'en-US')

/** The week's first day (0 = Sunday). */
export const weekStart = (locale: Locale) => (locale === 'nb-NO' ? 1 : 0)

/** The seven weekday indexes (0 = Sunday) in the order the calendar draws them. */
export const weekOrder = (locale: Locale) => Array.from({length: 7}, (_, i) => (i + weekStart(locale)) % 7)

/** Short weekday names in calendar order: Sun, Mon … in English; Man, Tir … Søn in Norwegian. */
export const weekdayShort = (locale: Locale, tr: Tr) => weekOrder(locale).map((d) => tr(`calendar day\u0004${DAYS[d]}`))

/** One letter per weekday, in calendar order: S M T W T F S; M T O T F L S. */
export const weekdayInitials = (locale: Locale, tr: Tr) => weekdayShort(locale, tr).map((d) => d.charAt(0).toUpperCase())

/** Whole weekday names in calendar order, for the column headers' accessible names. */
export const weekdayLong = (locale: Locale) =>
  // 2026-10-04 is a Sunday.
  weekOrder(locale).map((d) => new Date(Date.UTC(2026, 9, 4 + d)).toLocaleDateString(tag(locale), {weekday: 'long', timeZone: 'UTC'}))

/** The days around a month (UTC midnights), from the week's first day on or before the 1st, as many whole weeks as it touches. */
export function monthGrid(year: number, month: number, locale: Locale): Date[] {
  const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() - weekStart(locale) + 7) % 7
  const inMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return Array.from({length: Math.ceil((lead + inMonth) / 7) * 7}, (_, i) => new Date(Date.UTC(year, month, 1 - lead + i)))
}

const EN_DAY = new Intl.DateTimeFormat('en-US', {weekday: 'short', month: 'short', day: '2-digit', year: 'numeric', timeZone: 'UTC'})

/**
 * A day's button name, read as the day itself (no zone: UTC+14 must not name the 27th the
 * 28th). English as Date#toDateString ("Mon Sep 28 2026"); Norwegian "mandag 28. september 2026".
 */
export function dayName(year: number, month: number, day: number, locale: Locale): string {
  const d = new Date(Date.UTC(year, month, day, 12))
  if (locale === 'nb-NO') return d.toLocaleDateString('nb-NO', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'})
  const p = Object.fromEntries(EN_DAY.formatToParts(d).map((x) => [x.type, x.value]))
  return `${p.weekday} ${p.month} ${p.day} ${p.year}`
}
