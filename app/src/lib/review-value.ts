import type {Field} from './data'
import {formatDate, parseDate} from './date-format.ts'
import {listOptions} from './list-options.ts'

// Review changes shows a from → to field in the words the form shows it. Pure: node's tests load it.

/** One side of a from → to change as text (undefined: no value, or not such a field). A boolean is the component's. */
export function reviewText(field: Pick<Field, 'type' | 'options'>, v: unknown): string | undefined {
  if (v === undefined || v === null || v === '') return undefined
  // A picked option by the title the form gives it (listOptions: a plain entry capitalised,
  // {value, title} or {value, label} by its title); a value the list lacks, as it is stored.
  const options = typeof v === 'string' || typeof v === 'number' ? listOptions(field) : []
  if (options.length) return options.find((o) => o.value === v)?.title ?? String(v)
  const o = (field.options ?? {}) as {dateFormat?: string; timeFormat?: string}
  if (field.type === 'number' && typeof v === 'number') return String(v)
  // As the date input shows it: options.dateFormat (YYYY-MM-DD) and timeFormat (HH:mm), local time.
  if (field.type === 'datetime' && typeof v === 'string' && !Number.isNaN(Date.parse(v))) return formatDate(new Date(v), `${o.dateFormat ?? 'YYYY-MM-DD'} ${o.timeFormat ?? 'HH:mm'}`)
  if (field.type === 'date' && typeof v === 'string') {
    const d = parseDate(v, 'YYYY-MM-DD')
    return d ? formatDate(d, o.dateFormat ?? 'YYYY-MM-DD') : v
  }
  return undefined
}
