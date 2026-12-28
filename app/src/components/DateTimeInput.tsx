import {useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent} from 'react'
import {useFocusScope} from '../lib/focus-scope'
import {Calendar, ChevronLeft, ChevronRight, ChevronDown, EarthGlobe} from './icons'
import {translate, useLocale, useT, type Locale} from '../lib/i18n'
import {acceptsWord} from '../lib/hotkeys'
import {dayName, monthGrid, weekdayShort} from '../lib/calendar-days'
import {formatDate, formatWall, onTimeStep, parseDate} from '../lib/date-format'
import {calendarView, formatIn, instantIn, onZoneStep, parseIn, wallIn} from '../lib/field-zone'
import {unsavedElsewhere} from '../lib/edits'
import {localZone, zoneLongName, zoneShort} from '../lib/timezone'
import {reportParseError} from '../lib/parse-errors'
import {DocIdContext} from './doc-ids'
import {useFieldZone} from './FieldZone'

// Sanity's date-time input (J31): a text field in local time ("2026-09-06 11:00")
// that commits on blur or Enter when it parses (half-typed dates never land), plus a calendar popover — month select, year
// stepper, a day grid driven by the keyboard, a time box and "Set to current time".
// The store keeps ISO UTC, like Sanity's datetime. Sanity's options shape the box: dateFormat
// and timeFormat (moment tokens, defaults YYYY-MM-DD and HH:mm) and timeStep (minutes, for the
// time box). `dateOnly` is Sanity's date: no time, stored as YYYY-MM-DD. displayTimeZone and
// allowTimeZoneSwitch (FieldZone): the box and the calendar show and read the time in that zone.

const pad = (n: number) => String(n).padStart(2, '0')
const STORED_DATE = 'YYYY-MM-DD'
export type DateOptions = {dateFormat?: string; timeFormat?: string; timeStep?: number; displayTimeZone?: string; allowTimeZoneSwitch?: boolean}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
// The names as Sanity's calendar words them (its nb-NO pack: Januar, Mars; Man, Tir, Søn), by a
// context key, so "May" and "Sun" stay the calendar's own. The week (Monday first in Norwegian)
// and the day names come from lib/calendar-days, shared with the Releases calendar.
const monthNames = (locale: Locale) => MONTHS.map((m) => translate(locale, `calendar month\u0004${m}`))
const dayLabel = (d: Date, locale: Locale) => dayName(d.getFullYear(), d.getMonth(), d.getDate(), locale)
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes())

/**
 * `min`, `notice`: Sanity's schedule dialog (task-7821e8da66b7d5a9): the days before `min`
 * can't be picked, and `notice` heads the open calendar ("Select a date in the future.").
 */
export function DateTimeInput({id, value, onChange, onDraftChange, readOnly, dateOnly = false, options = {}, placeholder, calendarLabel, min, notice, autoFocus, showZone}: {id: string; value: string | undefined; onChange: (v: unknown) => void; onDraftChange?: (date: Date | undefined) => void; readOnly?: boolean; dateOnly?: boolean; options?: DateOptions; placeholder?: string; calendarLabel?: string; min?: Date; notice?: string; autoFocus?: boolean; showZone?: boolean}) {
  const t = useT()
  const format = dateOnly ? (options.dateFormat ?? STORED_DATE) : `${options.dateFormat ?? STORED_DATE} ${options.timeFormat ?? 'HH:mm'}`
  // The field's own zone, if its options give it one (none: this computer's, as before).
  const fieldZone = useFieldZone(id, options, value).zone
  const zone = dateOnly ? undefined : fieldZone
  const formatLocal = (d: Date) => (zone ? formatIn(d, format, zone) : formatDate(d, format))
  const parseLocal = (text: string) => (zone ? parseIn(text, format, zone) : parseDate(text, format))
  // A date is stored as the day itself (no time zone); a datetime as an instant.
  const stored = value ? (dateOnly ? parseDate(value, STORED_DATE) : new Date(value)) : undefined
  const shown = stored ? formatLocal(stored) : ''
  // Like TextInput: the box owns what is typed; a new value from outside wins.
  const [text, setText] = useState(shown)
  const [seen, setSeen] = useState(shown)
  // The example is today in this browser's zone: drawn once in the browser, as the server's
  // clock and zone would draw another and the page would hydrate to a mismatch.
  const [example, setExample] = useState<string>()
  useEffect(() => setExample(formatLocal(new Date())), [format, zone])
  if (shown !== seen) (setSeen(shown), setText(shown))
  const [open, setOpen] = useState(false)
  const invalid = text.trim() !== '' && !parseLocal(text)
  // In a document, the unreadable text is reported too: the field's header and the validation
  // list say it, as Sanity's useReportParseError (its wording there). The value stays as stored.
  const docId = useContext(DocIdContext)
  const parseError = invalid ? t('Invalid date. Must be on the format "{format}"', {format}) : null
  useEffect(() => {
    if (!docId) return
    reportParseError(docId, id, parseError)
    return () => reportParseError(docId, id, null)
  }, [docId, id, parseError])
  const button = useRef<HTMLButtonElement>(null)

  // What was typed: empty clears, a date commits, anything else waits (marked invalid).
  const typed = () => {
    if (text === shown) return
    if (text.trim() === '') return commit(undefined)
    const d = parseLocal(text)
    if (d) commit(d)
  }
  const commit = (picked: Date | undefined) => {
    // Typed, picked or set in the time box: on the time step's grid, as Sanity's (task-08d777306df00a8d).
    const d = picked && !dateOnly ? (zone ? onZoneStep(picked, options.timeStep, zone) : onTimeStep(picked, options.timeStep)) : picked
    const next = d ? formatLocal(d) : ''
    setText(next)
    setSeen(next)
    onChange(d ? (dateOnly ? formatDate(d, STORED_DATE) : d.toISOString()) : undefined)
  }
  // Typed but not committed yet (no Enter, no blur): an unsaved edit. Leaving asks first (B11's
  // prompt), and the leaving commits it when it parses (as a blur would: beforeunload, or the
  // page hidden), so the save, the unload send and this browser's kept edits carry it. Sanity's
  // loses it, unasked.
  const pending = !readOnly && text !== shown
  const latest = useRef(typed)
  latest.current = typed
  useEffect(() => {
    if (!pending) return
    const unsaved = () => true
    const hidden = () => document.visibilityState === 'hidden' && latest.current()
    const leaving = () => latest.current()
    unsavedElsewhere.add(unsaved)
    document.addEventListener('visibilitychange', hidden)
    addEventListener('beforeunload', leaving)
    return () => (unsavedElsewhere.delete(unsaved), document.removeEventListener('visibilitychange', hidden), removeEventListener('beforeunload', leaving))
  }, [pending])

  // The pane's undo would move focus to another field and commit this text on blur.
  // Until it is committed, Undo restores the displayed date and Redo waits.
  const box = useRef<HTMLInputElement>(null)
  const local = !!docId && pending
  useLayoutEffect(() => {
    if (!local) return
    // The Edit menu sends beforeinput. Catch it before the pane's capture listener.
    const menu = (e: InputEvent) => {
      if (e.target !== box.current || (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo')) return
      e.preventDefault()
      e.stopPropagation()
      if (e.inputType === 'historyUndo') setText(shown)
    }
    document.addEventListener('beforeinput', menu, true)
    return () => document.removeEventListener('beforeinput', menu, true)
  }, [local, shown])

  return (
    <div className="datetime" data-date-only={dateOnly || undefined} data-invalid={invalid || undefined}>
      <div className="datetime-box">
        <input
          ref={box}
          id={id}
          className="input"
          autoComplete="off"
          placeholder={placeholder ?? (example && t('e.g. {example}', {example}))}
          value={text}
          readOnly={readOnly}
          autoFocus={autoFocus}
          aria-invalid={invalid || undefined}
          onChange={(e) => {
            const next = e.target.value
            setText(next)
            // Undoing back to the displayed text keeps the exact stored instant, as typed() does.
            onDraftChange?.(next === shown ? stored : parseLocal(next))
          }}
          onBlur={() => typed()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !acceptsWord(e)) typed()
            const key = e.key.toLowerCase()
            if (!local || !(e.metaKey || e.ctrlKey) || e.altKey || (key !== 'z' && key !== 'y')) return
            e.preventDefault()
            if (key === 'z' && !e.shiftKey) setText(shown)
          }}
        />
        <button ref={button} type="button" className="icon-btn" aria-label={calendarLabel ?? t('Open calendar')} data-tip={calendarLabel ?? t('Select date')} disabled={readOnly} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <Calendar />
        </button>
      </div>
      {invalid && (
        <p className="field-error" role="alert">
          {t('Not a valid date. Use the format {format}.', {format: formatWall({year: 2026, month: 9, day: 6, hour: 11, minute: 0}, format)})}
        </p>
      )}
      {open && (
        <DatePicker
          value={stored}
          dateOnly={dateOnly}
          timeStep={options.timeStep}
          min={min}
          notice={notice}
          showZone={showZone}
          zone={zone}
          onPick={(d) => commit(d)}
          onClose={() => (setOpen(false), button.current?.focus())}
        />
      )}
    </div>
  )
}

// Sanity's popovers shift to stay 4 px inside the window: at 390 px the 362 px calendar would run off the right.
function inside(el: HTMLElement) {
  el.style.removeProperty('translate')
  // No room under the field: above it, as Sanity's (its popover flips), when there is room there.
  const below = el.getBoundingClientRect()
  const field = el.parentElement?.getBoundingClientRect()
  if (field && below.bottom > document.documentElement.clientHeight - 4 && field.top - below.height - 8 >= 0) el.dataset.above = ''
  const r = el.getBoundingClientRect()
  const shift = Math.max(Math.min(0, document.documentElement.clientWidth - 4 - r.right), 4 - r.left)
  if (shift) el.style.translate = `${shift}px 0`
}

function DatePicker({value: stored, dateOnly, timeStep = 1, min, notice, showZone, zone, onPick, onClose}: {value?: Date; dateOnly: boolean; timeStep?: number; min?: Date; notice?: string; showZone?: boolean; zone?: string; onPick: (d: Date) => void; onClose: () => void}) {
  const t = useT()
  const locale = useLocale()
  // In a field's own zone the calendar works on that zone's clock: `view` is an instant's day (a local
  // Date) and time ("HH:mm") as the zone shows them, `at` the instant a picked day and time name there.
  // The time never passes through a local Date: this computer's own DST gap would move it an hour.
  const view = (d: Date) => calendarView(d, zone)
  // Only a day pick carries over the part of the stored time that the HH:mm box can't show.
  const at = (y: number, m: number, d: number, h: number, mi: number, clock?: Date) => {
    const ms = clock?.getMilliseconds() ?? 0
    if (!zone) return new Date(y, m, d, h, mi, clock?.getSeconds() ?? 0, ms)
    const second = clock ? wallIn(clock, zone).second : 0
    const picked = instantIn({year: y, month: m + 1, day: d, hour: h, minute: mi, second}, zone)
    picked.setUTCMilliseconds(ms)
    return picked
  }
  const shown = stored && view(stored)
  const value = shown?.day
  const [focused, setFocused] = useState(() => value ?? view(new Date()).day)
  const [year, setYear] = useState(String(focused.getFullYear()))
  // With no value yet, a picked day takes the current time on the step's grid, as Sanity's: 00:00
  // stored the instant before midnight UTC, the previous day for a site that formats in UTC.
  const [time, setTime] = useState(() => {
    if (shown) return shown.time
    const [h, m] = view(new Date()).time.split(':').map(Number)
    return `${pad(h!)}:${pad(m! - (m! % timeStep))}`
  })
  const root = useRef<HTMLDivElement | null>(null)
  // J43: Tab stays in the picker, Escape closes it, focus goes back to its button.
  const scope = useFocusScope<HTMLDivElement>({trap: true, onDismiss: onClose})
  const grid = useRef<HTMLDivElement>(null)
  const today = view(new Date()).day

  useEffect(() => setYear(String(focused.getFullYear())), [focused])
  // Focus lands on the selected (or today's) day, as in Sanity, and follows the arrow keys. Any other
  // change of day (month, year, "Set to current time") leaves it on the control in use: moved to a
  // day, the next Enter there picked it.
  const follow = useRef(focused)
  useEffect(() => {
    if (follow.current === focused) grid.current?.querySelector<HTMLButtonElement>('[data-focused="true"]')?.focus()
  }, [focused])
  // A click outside closes it.
  useEffect(() => {
    const away = (e: MouseEvent) => root.current && !root.current.contains(e.target as Node) && onClose()
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [onClose])

  const withTime = (d: Date) => {
    const [h, m] = time.split(':').map(Number)
    return at(d.getFullYear(), d.getMonth(), d.getDate(), Number.isFinite(h) ? h! : 0, Number.isFinite(m) ? m! : 0, dateOnly ? undefined : stored)
  }
  const pick = (d: Date) => (setFocused(d), onPick(withTime(d)))
  const earliest = min && new Date(min.getFullYear(), min.getMonth(), min.getDate())
  // In the earliest day's own month, never a day before it: Tab could reach none.
  const turnTo = (year: number, month: number) => {
    const d = new Date(year, month, Math.min(focused.getDate(), 28))
    setFocused(earliest && d < earliest && d.getFullYear() === earliest.getFullYear() && d.getMonth() === earliest.getMonth() ? earliest : d)
  }

  // Whole weeks from the week's first day on or before the 1st, as many as the month needs.
  const days = monthGrid(focused.getFullYear(), focused.getMonth(), locale).map((d) => new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))

  const onGridKey = (e: KeyboardEvent) => {
    const step = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7}[e.key]
    if (step) (e.preventDefault(), setFocused((follow.current = addDays(focused, step))))
    // The day that has the focus, which Shift+Tab can put on another than `focused`; a disabled one takes no click.
    else if (e.key === 'Enter' || e.key === ' ') (e.preventDefault(), (e.target as HTMLElement).click())
  }

  return (
    <div
      ref={(el) => {
        root.current = el
        scope(el)
        if (el) inside(el)
      }}
      className="popover datepicker"
      role="dialog"
      aria-label={t('Select date')}
      // Safari gives a clicked button no focus: Escape and the arrow keys would go nowhere.
      onClick={(e) => (e.target as Element).closest('button')?.focus()}
    >
      {notice && (
        <p className="dp-notice" role="alert">
          {notice}
        </p>
      )}
      <div className="dp-head">
        <span className="dp-month">
          <select aria-label={t('Month')} value={focused.getMonth()} onChange={(e) => turnTo(focused.getFullYear(), Number(e.target.value))}>
            {monthNames(locale).map((m, i) => (
              <option key={i} value={i}>
                {m}
              </option>
            ))}
          </select>
          <ChevronDown />
        </span>
        <button type="button" className="icon-btn" aria-label={t('Go to previous year')} onClick={() => turnTo(focused.getFullYear() - 1, focused.getMonth())}>
          <ChevronLeft />
        </button>
        <input
          className="dp-year"
          inputMode="numeric"
          aria-label={t('Year')}
          value={year}
          onChange={(e) => {
            setYear(e.target.value)
            if (/^\d{4}$/.test(e.target.value)) turnTo(Number(e.target.value), focused.getMonth())
          }}
          // The new task's deadline sits in a form: Enter here must not send it.
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        />
        <button type="button" className="icon-btn" aria-label={t('Go to next year')} onClick={() => turnTo(focused.getFullYear() + 1, focused.getMonth())}>
          <ChevronRight />
        </button>
      </div>
      <div className="dp-grid" ref={grid} onKeyDown={onGridKey}>
        {weekdayShort(locale, t).map((d, i) => (
          <span key={i} className="dp-weekday">
            {d}
          </span>
        ))}
        {days.map((d) => {
          const selected = !!value && sameDay(d, value)
          const isFocused = sameDay(d, focused)
          const before = !!earliest && d < earliest
          return (
            <button
              key={d.toDateString()}
              type="button"
              aria-label={dayLabel(d, locale)}
              aria-pressed={selected}
              data-testid={`calendar-day-${d.toDateString().replaceAll(' ', '-')}`}
              data-outside={d.getMonth() !== focused.getMonth() || undefined}
              data-today={sameDay(d, today) || undefined}
              data-selected={selected || undefined}
              data-focused={isFocused}
              tabIndex={isFocused ? 0 : -1}
              disabled={before}
              onClick={() => pick(d)}
            >
              {d.getDate()}
            </button>
          )
        })}
      </div>
      {/* Sanity's date picker ends with a rule and an empty strip; a datetime's holds the time. */}
      {dateOnly && <div className="dp-foot" />}
      {!dateOnly && <div className="dp-foot">
        <span className="dp-time">
          <input
            type="time"
            step={timeStep * 60}
            aria-label={t('Select time')}
            value={time}
            onChange={(e) => {
              setTime(e.target.value)
              const m = /^(\d{1,2}):(\d{2})$/.exec(e.target.value)
              if (m && value && Number(m[1]) < 24 && Number(m[2]) < 60)
                onPick(at(value.getFullYear(), value.getMonth(), value.getDate(), Number(m[1]), Number(m[2])))
            }}
            // The stored time is on the step's grid; the box shows it once typing there ends (not per key, so 14:45 can be typed).
            onBlur={() => shown && setTime(shown.time)}
          />
        </span>
        <button
          type="button"
          className="btn-text"
          onClick={() => {
            let now = new Date()
            // On the time step's grid, as Sanity's picker (15: 11:07 → 11:00), in the zone shown.
            if (zone) (now.setSeconds(0, 0), (now = onZoneStep(now, timeStep, zone)))
            else now.setMinutes(now.getMinutes() - (now.getMinutes() % timeStep), 0, 0)
            const then = view(now)
            setTime(then.time)
            setFocused(then.day)
            onPick(now)
          }}
        >
          {t('Set to current time')}
        </button>
        {/* Sanity's schedule calendar names the zone its times are in: this computer's. */}
        {showZone && (
          <span className="dp-zone" title={zoneLongName(localZone())}>
            <EarthGlobe /> {zoneShort(localZone())}
          </span>
        )}
      </div>}
    </div>
  )
}
