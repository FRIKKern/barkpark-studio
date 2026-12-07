import assert from 'node:assert/strict'
import {test} from 'node:test'
import {deskFilterParams, listFilter, normalizeDesk, unsupportedOps, type DeskFilter} from './desk.ts'
import {resolveToday} from './today.ts'

const clock = new Date('2026-11-20T23:30:00Z') // 21 November in Oslo, still the 20th in UTC.
const events = [
  {id: 'end-today', sluttdato: '2026-11-21', dato: '2026-11-20'},
  {id: 'end-yesterday', sluttdato: '2026-11-20', dato: '2026-11-21'},
  {id: 'start-today', dato: '2026-11-21'},
  {id: 'start-yesterday', dato: '2026-11-20'},
  {id: 'null-end-tomorrow', sluttdato: null, dato: '2026-11-22'},
  {id: 'null-end-yesterday', sluttdato: null, dato: '2026-11-20'},
  {id: 'undated'},
  {id: 'null-dates', sluttdato: null, dato: null},
  {id: 'empty-end', sluttdato: '', dato: '2026-11-21'},
]

type Event = (typeof events)[number]
type Match = (event: Event) => boolean

// Exercise the declared pane's query string against the matching rules of /v1/data/query.
// The backend resolves $today and ANDs clauses within each branch of the OR.
function listRows(filter: DeskFilter, zone = 'Europe/Oslo') {
  const desk = normalizeDesk({
    id: 'root', type: 'list', items: [{id: 'events', type: 'document_type_list', typeName: 'arrangement', filter}],
  })
  const list = listFilter(desk.items?.[0])
  assert.deepEqual(unsupportedOps(list), [])
  const terms = new URLSearchParams(deskFilterParams(list))
  const and: Match[] = []
  const or = new Map<string, Match[]>()
  for (const [key, value] of terms) {
    const term = key.match(/^filter(?:\[\$or\]\[(\d+)\])?\[content\.(sluttdato|dato)\]\[(is|gte|lt)\]$/)
    assert.ok(term, key)
    const [, branch, field, op] = term
    if (op === 'is') assert.equal(value, 'null')
    else assert.equal(value, '$today', 'Barkpark resolves the token on the read')
    const operand = resolveToday(value, clock, zone)
    const matches: Match = (event) => {
      const date = event[field as 'sluttdato' | 'dato']
      if (op === 'is') return date == null
      return date != null && (op === 'gte' ? date >= operand : date < operand)
    }
    const clauses = branch === undefined ? and : or.get(branch) ?? []
    clauses.push(matches)
    if (branch !== undefined) or.set(branch, clauses)
  }
  return events.filter((event) => and.every((f) => f(event)) &&
    (!or.size || [...or.values()].some((clauses) => clauses.every((f) => f(event))))).map(({id}) => id)
}

test('a declared list compares end dates to today in the workspace zone', () => {
  const filter = {'content.sluttdato': {gte: '$today'}}
  assert.deepEqual(listRows(filter), ['end-today'])
  assert.deepEqual(listRows(filter, 'UTC'), ['end-today', 'end-yesterday'])
})

test('Kommende uses the start date when the end date is missing or null', () => {
  const filter: DeskFilter = {$or: [
    {'content.sluttdato': {gte: '$today'}},
    {'content.sluttdato': null, 'content.dato': {gte: '$today'}},
  ]}
  assert.deepEqual(listRows(filter), ['end-today', 'start-today', 'null-end-tomorrow'])
})

test('Gjennomførte keeps the end date when present and excludes undated events', () => {
  const filter: DeskFilter = {$or: [
    {'content.sluttdato': {lt: '$today'}},
    {'content.sluttdato': null, 'content.dato': {lt: '$today'}},
  ]}
  assert.deepEqual(listRows(filter), ['end-yesterday', 'start-yesterday', 'null-end-yesterday', 'empty-end'])
})
