// @vitest-environment happy-dom
import {act, createElement} from 'react'
import {createRoot} from 'react-dom/client'
import {readFileSync} from 'node:fs'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {NB as nb} from '../src/i18n/nb'
import {LocaleProvider} from '../src/lib/i18n'
import type {PublishReview} from '../src/lib/publish-review'

// Publish's review in an editor's words. Only Barkpark is a stand-in here (`bpFetch` and the file
// info route): every read goes through the studio's own functions, with their real staleTime. It
// answers as Barkpark does: 404 for a document this editor may not see, and a read that is not `fresh`
// from what was read a moment ago (`shared`).
const field = (name: string, title: string, type: string, more = {}) => ({name, title, type, ...more})
const venue = field('venue', 'Venue', 'reference', {refType: 'place'})
const schemas = [
  {name: 'place', title: 'Place', fields: [field('title', 'Name', 'string')]},
  // A stay has no title of its own: its list title is its place's.
  {name: 'stay', title: 'Stay', fields: [field('place', 'Place', 'reference', {refType: 'place'})], listPreview: {title: 'place.title'}},
  {name: 'quoteBlock', title: 'Quote', fields: []},
  {name: 'event', title: 'Event', fields: [
    venue,
    field('guest', 'Guest', 'reference', {to: [{type: 'place'}, {type: 'stay'}]}),
    field('stay', 'Stay', 'reference', {refType: 'stay'}),
    field('partners', 'Partners', 'arrayOf', {of: {name: '', type: 'reference', refType: 'place'}}),
    field('host', 'Host', 'composite', {fields: [field('place', 'Host place', 'reference', {refType: 'place'}), field('since', 'Since', 'string')]}),
    field('acts', 'Acts', 'arrayOf', {of: {name: 'act', type: 'composite', fields: [field('stage', 'Stage', 'reference', {refType: 'place'}), field('minutes', 'Minutes', 'number')]}}),
    field('mood', 'Mood', 'select', {options: [{value: 'calm-01', title: 'Calm evening'}, {value: 'calm-02', title: 'Calm evening'}]}),
    field('moods', 'Moods', 'arrayOf', {of: {name: '', type: 'string'}, options: {list: [{value: 'calm-01', title: 'Calm evening'}, {value: 'loud-01', title: 'Loud night'}]}}),
    field('subject', 'Subject', 'codelist', {codelistId: 'onix:thema'}),
    field('spot', 'Spot', 'geopoint'),
    field('banner', 'Banner', 'image', {fields: [field('place', 'Place', 'reference', {refType: 'place'})]}),
    field('guests', 'Guests', 'arrayOf', {of: [{name: '', type: 'reference', refType: 'place'}, {name: '', type: 'reference', refType: 'stay'}]}),
    field('day', 'Day', 'date', {options: {dateFormat: 'D MMMM'}}),
    field('doors', 'Doors', 'datetime', {options: {dateFormat: 'D MMMM', displayTimeZone: 'America/New_York', allowTimeZoneSwitch: false}}),
    field('closes', 'Closes', 'datetime', {options: {displayTimeZone: 'America/New_York', allowTimeZoneSwitch: false}}),
    field('twins', 'Twins', 'composite', {fields: [field('left', 'Side', 'string'), field('right', 'Side', 'string'), field('since', 'Since', 'string')]}),
    field('weakly', 'Weakly', 'reference', {refType: 'place', weak: true}),
    field('address', 'Address', 'slug'),
    field('page', 'Page', 'arrayOf', {of: [{name: 'hero', type: 'composite', title: 'Hero', fields: [field('text', 'Text', 'string')]}, {name: 'quote', type: 'composite', namedType: 'quoteBlock', fields: [field('text', 'Text', 'string')]}, {name: 'bare', type: 'composite', fields: [field('text', 'Text', 'string')]}]}),
    field('open', 'Open to all', 'boolean'),
    field('starts', 'Starts', 'datetime'),
    field('seats', 'Seats', 'number'),
    field('photo', 'Photo', 'image'),
    field('programme', 'Programme', 'file'),
  ]},
]
type Stored = {_id: string; _type: string} & Record<string, unknown>
const place = (id: string, title?: string, more = {}): Stored => ({_id: id, _publishedId: id, _type: 'place', ...(title && {title}), ...more})
const DOCS = [
  place('harbour', 'Harbour Café'), place('harbour-2', 'Harbour Café'), place('library', 'Old Library'),
  place('nameless'), place('nameless-2'), place('attic', 'New Attic', {_id: 'drafts.attic', _draft: true}),
  place('secret', 'Secret Bunker'), place('secret-2', 'Secret Cellar'), place('broken', 'Broken Barn'), place('broken-2', 'Broken Boat'),
  place('refused', 'Refused Room'),
  {_id: 'stay-1', _publishedId: 'stay-1', _type: 'stay', place: {_type: 'reference', _ref: 'harbour'}},
  {_id: 'stay-2', _publishedId: 'stay-2', _type: 'stay', place: {_type: 'reference', _ref: 'harbour-2'}},
  {_id: 'stay-3', _publishedId: 'stay-3', _type: 'stay', place: {_type: 'reference', _ref: 'secret'}},
  {_id: 'stay-4', _publishedId: 'stay-4', _type: 'stay', place: {_type: 'reference', _ref: 'attic'}},
]
const STATUS: Record<string, number> = {secret: 404, 'secret-2': 404, refused: 403, broken: 500, 'broken-2': 500}
const THEMA = {codelistId: 'onix:thema', name: 'thema', values: [{value: 'A', label: 'The Arts', children: [{value: 'AV', label: 'Music', children: []}]}]}

/** Barkpark: its documents, what it refuses, what it was asked, and answers it is holding back. */
const core = vi.hoisted(() => ({docs: new Map<string, Record<string, unknown>>(), status: {} as Record<string, number>, asked: [] as string[], shared: new Map<string, unknown>(), model: true, hold: null as Promise<void> | null}))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({validator() { return this }, handler: (fn: unknown) => fn}),
  createMiddleware: () => ({server() { return this }, client() { return this }}),
}))
vi.mock('@tanstack/react-start/server-only', () => ({}))
vi.mock('@tanstack/react-start/server', () => ({getCookie: () => undefined, getRequestHeader: () => undefined, getRequestUrl: () => new URL('https://studio.example/')}))
vi.mock('../src/server/listen', () => ({resumeMark: () => undefined}))
vi.mock('../src/server/schemas', () => ({readSchemas: async () => { if (core.model) return schemas; throw new Error('Barkpark /v1/schemas → 500') }, readDesk: async () => [], readRest: async () => [], fieldIcons: (fields: unknown) => fields, schemaIcon: () => undefined, STUDIO_TYPES: []}))
vi.mock('../src/server/barkpark', () => ({
  workspaceLocale: vi.fn(), scope: () => ({}), requestToken: () => 'synthetic-token', dataset: () => 'stage',
  bpFetch: async (path: string, _init?: unknown, _token?: unknown, {fresh = false}: {fresh?: boolean} = {}) => {
    core.asked.push(path)
    if (!fresh && core.shared.has(path)) return Response.json({result: core.shared.get(path)})
    if (core.hold) await core.hold
    const url = new URL(path, 'https://core.example')
    const answer = (result: unknown) => Response.json({result})
    if (url.pathname.startsWith('/v2025-02-19/data/query/')) {
      const ids = JSON.parse(url.searchParams.get('$ids')!) as string[]
      return answer([...core.docs.values()].filter((d) => ids.includes(d._id as string) && core.status[d._publishedId as string] !== 404).map(({_id, _type}) => ({_id, _type})))
    }
    if (url.pathname.startsWith('/v1/codelists/')) return Response.json(THEMA)
    if (url.pathname.startsWith('/v1/data/query/')) return answer({documents: []})
    const [type, id] = url.pathname.split('/').slice(-2) as [string, string]
    const doc = core.docs.get(id)
    if (core.status[id]) return Response.json({error: {}}, {status: core.status[id]})
    return doc?._type === type ? answer(doc) : Response.json({error: {}}, {status: 404})
  },
}))
vi.mock('../src/lib/edits', () => ({reasonOf: () => undefined}))
vi.mock('../src/components/FileInput', async () => ({useFileInfo: (await import('../src/lib/file-info')).useFileInfo}))
const {schemasQuery} = await import('../src/lib/data')
const {PublishReviewDialog, BulkPublishReviewDialog} = await import('../src/components/PublishReviewDialog')

const ref = (id: string) => ({_type: 'reference', _ref: id})
const review = (before: Record<string, unknown>, after: Record<string, unknown>): PublishReview => ({
  id: 'e1', type: 'event', draftRevision: 'd', draftHash: 'h', publishedRevision: 'p', diffDigest: 'x', review: 'signed',
  before: {title: 'Concert', content: before}, result: {title: 'Concert', content: after},
})
let node: HTMLDivElement
let root: ReturnType<typeof createRoot>
let qc: QueryClient
const confirmed = vi.fn(async () => {})
const files: Record<string, string> = {}
beforeEach(() => {
  core.docs = new Map(DOCS.map((d) => [d._publishedId as string, d]))
  core.status = {...STATUS}
  core.asked = []
  core.hold = null
  core.model = true
  core.shared = new Map()
  confirmed.mockClear()
  for (const [id, name] of [['1', 'poster.jpg'], ['2', 'poster.jpg'], ['3', 'cover.jpg']] as const) files[id] = name
  vi.stubGlobal('fetch', async (url: string) => {
    const name = files[/media\/(.*)\/info/.exec(url)![1]!]
    return name ? Response.json({name}) : new Response('', {status: 404})
  })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
})
afterEach(() => {
  vi.useRealTimers()
  act(() => root.unmount())
  node.remove()
  vi.unstubAllGlobals()
})
let redraw: () => void
async function draw(el: ReturnType<typeof createElement>, locale: 'en' | 'nb-NO' = 'en') {
  redraw = () => root.render(createElement(QueryClientProvider, {client: qc, children: createElement(LocaleProvider, {data: {locale, strings: locale === 'en' ? undefined : nb}, children: createElement(el.type, {...(el.props as object)})})}))
  await act(async () => redraw())
  if (!vi.isFakeTimers()) await settle()
}
const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 5))))
}
/** As the document's pane gives it: a field's title. */
const labelOf = (path: string) => schemas.find((s) => s.name === 'event')!.fields.find((f) => f.name === path)?.title ?? path
const show = (before: Record<string, unknown>, after: Record<string, unknown>, locale?: 'en' | 'nb-NO') =>
  draw(createElement(PublishReviewDialog, {title: 'Concert', prepare: async () => review(before, after), refresh: async () => null, confirm: confirmed, canPublish: true, labelOf, onClose: () => {}}), locale)
/** Taken down, for another in the same test. */
const again = () => {
  act(() => root.unmount())
  root = createRoot(node)
}
const act_ = async (press: () => void) => {
  await act(async () => press())
  await settle()
}
const change = (path: string) => node.querySelector(`.publish-review-changes li[data-path="${path}"]`)!
const result = (path: string) => node.querySelector(`.publish-review-result [data-path="${path}"] dd`)!.textContent
const both = (path: string) => change(path).querySelector('.publish-review-list') ? ['(list)', change(path).querySelector('.publish-review-pair')!.textContent] : (['del', 'ins'] as const).map((side) => change(path).querySelector(side)!.textContent)
const publish = () => node.querySelector<HTMLButtonElement>('[data-testid="publish-review-confirm"]')!
/** Barkpark holds its answers from now until the returned function is called. */
const holdAnswers = () => {
  let go!: () => void
  core.hold = new Promise((r) => (go = r))
  return async () => {
    core.hold = null
    go()
    await settle()
  }
}
const lines = (path: string) => [...change(path).querySelectorAll('.publish-review-also')].map((x) => x.textContent)
const noCode = () => expect(node.textContent).not.toMatch(/_ref|_type|_key|[{}]/)

it('a reference reads as its document’s title, in the old value, the new one and the result', async () => {
  await show({venue: ref('harbour')}, {venue: ref('library')})
  expect(change('venue').querySelector('del')!.textContent).toBe('Harbour Café · harbour')
  expect(change('venue').querySelector('ins')!.textContent).toBe('Old Library · library')
  expect(result('venue')).toBe('Old Library · library')
  expect(lines('venue')).toEqual([])
  noCode()
})

it('a reference stored as a bare id, and one in a field the schema does not have', async () => {
  await show({}, {venue: 'harbour', gone: ref('library')})
  expect(result('venue')).toBe('Harbour Café · harbour')
  expect(result('gone')).toBe('Old Library · library')
})

it('references in a list, in an object and in a list’s rows', async () => {
  await show({partners: [ref('harbour')]}, {partners: [ref('harbour'), ref('library')], host: {place: ref('harbour'), since: '1999'}, acts: [{_key: 'a', _type: 'act', stage: ref('library'), minutes: 40}]})
  expect(change('partners').querySelector('.publish-review-pair')!.textContent).toBe('Added: Old Library · library1 other is unchanged')
  expect([...node.querySelectorAll('.publish-review-result [data-path="partners"] li')].map((x) => x.textContent)).toEqual(['Harbour Café · harbour', 'Old Library · library'])
  expect(result('host')).toBe('Host placeHarbour Café · harbourSince1999')
  expect(result('acts')).toBe('StageOld Library · libraryMinutes40')
  for (const path of ['partners', 'host', 'acts']) expect(lines(path)).toEqual([])
  noCode()
})

it('a document without a title, a deleted one, a refused one and a failed read say so in Norwegian', async () => {
  await show({}, {partners: [ref('nameless'), ref('deleted'), ref('secret'), ref('refused'), ref('broken')]}, 'nb-NO')
  expect([...node.querySelectorAll('.publish-review-result [data-path="partners"] li')].map((x) => x.textContent)).toEqual(['Uten tittel · nameless', 'Ikke funnet, eller du har ikke tilgang · deleted', 'Ikke funnet, eller du har ikke tilgang · secret', 'Du har ikke tilgang · refused', 'Kunne ikke laste dokumentet · broken'])
})

it('a picked option by its title, a yes/no as On or Off, a picture as itself, null in words', async () => {
  await show({open: true}, {open: false, mood: 'calm-01', photo: {_type: 'image', asset: {_type: 'reference', _ref: 'asset-1'}, alt: 'The stage'}, note: null})
  expect(change('open').querySelector('del')!.textContent).toBe('On')
  expect(result('open')).toBe('Off')
  expect(result('mood')).toBe('Calm evening · calm-01')
  expect(node.querySelector('.publish-review-result img')!.getAttribute('alt')).toBe('The stage')
  expect(result('photo')).toContain('poster.jpg · asset-1')
  expect(result('note')).toBe('(no value)')
  noCode()
})

it('Publish selected’s review reads the same, its fields by their titles', async () => {
  await draw(createElement(BulkPublishReviewDialog, {reviews: [{name: 'Concert', review: review({venue: ref('harbour')}, {venue: ref('library')})}], canPublish: true, onAnswer: () => {}}))
  const li = node.querySelector('li[data-path="venue"]')!
  expect(li.querySelector('strong')!.textContent).toBe('Venue')
  expect(li.querySelector('ins')!.textContent).toBe('Old Library · library')
  noCode()
})

it('a map point, a list of choices and a code list as the form shows them, in both languages', async () => {
  const value = {spot: {_type: 'geopoint', lat: 59.9, lng: 10.7}, moods: ['calm-01', 'loud-01'], subject: 'AV'}
  await show({}, value)
  expect(result('spot')).toBe('Latitude59.9Longitude10.7')
  expect([...node.querySelectorAll('.publish-review-result [data-path="moods"] li')].map((x) => x.textContent)).toEqual(['Calm evening', 'Loud night'])
  expect(result('subject')).toBe('AV — The Arts › Music')
  again()
  await show({}, {...value, subject: 'XX'}, 'nb-NO')
  expect(result('spot')).toBe('Breddegrad59.9Lengdegrad10.7')
  expect(result('subject')).toBe('XX (ikke i listen)')
})

it('an item with only a type or a key is not blank', async () => {
  await show({}, {other: [{_type: 'divider', _key: 'a'}, {_key: 'b'}]})
  expect([...node.querySelectorAll('.publish-review-result [data-path="other"] li')].map((x) => x.textContent)).toEqual(['divider (empty object)', '(empty object)'])
  noCode()
})

it('a file whose name was refused shows its id and no picture', async () => {
  await show({}, {photo: image('8')})
  expect(result('photo')).toBe('asset-8')
  expect(node.querySelector('.publish-review-result img')).toBeNull()
})

// What is stored and no word shows is said on a line of its own. `both`: the two values as read;
// `also`: the lines. Without them, only that something tells the two apart.
const image = (id: string, more = {}) => ({_type: 'image', asset: {_type: 'reference', _ref: `asset-${id}`}, ...more})
const text = (href: string) => [{_type: 'block', _key: 'a', children: [{_type: 'span', _key: 'b', text: 'Tickets', marks: ['l']}], markDefs: [{_key: 'l', _type: 'link', href}]}]
/** A time as the form shows it here, and as it is stored. */
const at = (iso: string) => {
  const d = new Date(iso)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())} · ${iso}`
}
const turn = (key: string, more = {}) => ({_key: key, _type: 'act', ...more})
type Case = [name: string, path: string, before: unknown, after: unknown, said?: {both?: [string, string]; also?: string[]}]
const cases: Case[] = [
  ['two documents with one title', 'venue', ref('harbour'), ref('harbour-2'), {both: ['Harbour Café · harbour', 'Harbour Café · harbour-2'], also: []}],
  ['two such, swapped in a list', 'partners', [ref('harbour'), ref('harbour-2')], [ref('harbour-2'), ref('harbour')], {also: []}],
  ['which of two such leaves a list', 'partners', [ref('harbour'), ref('harbour-2')], [ref('harbour-2')], {also: []}],
  ['two such, in an object', 'host', {place: ref('harbour')}, {place: ref('harbour-2')}, {also: []}],
  ['two such, in a list’s rows', 'acts', [turn('a', {stage: ref('harbour'), minutes: 40})], [turn('a', {stage: ref('harbour-2'), minutes: 40})], {also: []}],
  ['a field added to a reference', 'venue', ref('harbour'), {...ref('harbour'), _weak: true}, {also: ['Also changed: Venue · Weak reference (not set) → On']}],
  ['two hidden documents', 'venue', ref('secret'), ref('secret-2'), {both: ['Not found, or you do not have access · secret', 'Not found, or you do not have access · secret-2']}],
  ['two documents that could not be read', 'venue', ref('broken'), ref('broken-2')],
  ['two documents without a title', 'venue', ref('nameless'), ref('nameless-2')],
  ['two titles that come through another reference', 'stay', ref('stay-1'), ref('stay-2'), {both: ['Harbour Café · stay-1', 'Harbour Café · stay-2']}],
  ['a time’s seconds', 'starts', '2027-03-01T18:00:05Z', '2027-03-01T18:00:45Z', {both: [at('2027-03-01T18:00:05Z'), at('2027-03-01T18:00:45Z')], also: []}],
  ['two options with one title', 'mood', 'calm-01', 'calm-02', {both: ['Calm evening · calm-01', 'Calm evening · calm-02'], also: []}],
  ['an option’s title against the text itself', 'mood', 'calm-01', 'Calm evening'],
  ['only _type', 'host', {_type: 'host', since: '1999'}, {_type: 'band', since: '1999'}, {also: ['Also changed: Host · Type host → band']}],
  ['only a hidden key, in an unknown object', 'other', {_kind: 'a'}, {_kind: 'b'}, {also: ['Also changed: other · _kind a → b']}],
  ['an older image’s url', 'photo', image('1', {url: 'https://old.example/a.jpg'}), image('1', {url: 'https://old.example/b.jpg'}), {also: ['Also changed: Photo · url https://old.example/a.jpg → https://old.example/b.jpg']}],
  ['another file with the same name', 'programme', {...image('1'), _type: 'file'}, {...image('2'), _type: 'file'}, {both: ['poster.jpg · asset-1', 'poster.jpg · asset-2'], also: []}],
  ['another image with the same name', 'photo', image('1'), image('2'), {also: []}],
  ['an image in the older shape and the same in the new', 'photo', {assetId: '1'}, image('1')],
  ['true against "On"', 'open', true, 'On'],
  ['a bare id against a reference object', 'venue', 'harbour', ref('harbour')],
  ['an item’s key', 'acts', [turn('a', {minutes: 40})], [turn('b', {minutes: 40})], {also: ['Also changed: Acts Key: a → Key: b']}],
  ['"(no value)" against null', 'note', '(no value)', null],
  ['"(not set)" against no field', 'note', undefined, '(not set)'],
  ['an empty list against its words', 'note', [], '(empty list)'],
  ['5 against "5"', 'seats', 5, '5', {also: ['Also changed: Seats 5 (number) → 5 (text)']}],
  ['5 against "5" in a list', 'note', [5], ['5']],
  ['a text against a list of that text', 'note', 'Jazz', ['Jazz']],
  ['a list against a list in a list', 'note', ['Jazz'], [['Jazz']]],
  ['a blank at the end', 'note', 'Jazz', 'Jazz '],
  ['a blank more inside', 'note', 'Jazz night', 'Jazz  night'],
  ['an invisible character', 'note', 'Jazz', 'Ja\u200bzz', {also: ['Also changed: note Jazz → Ja[an invisible character]zz']}],
  ['an accent stored in two characters', 'note', 'Caf\u00e9', 'Cafe\u0301'],
  ['a control character', 'note', 'Jazz', 'Ja\u0007zz', {also: ['Also changed: note Jazz → Ja[an invisible character]zz']}],
  ['a blank Braille letter', 'note', 'Jazz', 'Jazz\u2800'],
  ['an emoji’s own invisible part, alone', 'note', 'We \u2764 jazz', 'We \u2764\ufe0f jazz', {also: ['Also changed: note We \u2764 jazz → We \u2764[an invisible character] jazz']}],
  ['a value moved between two fields with one title', 'twins', {left: 'Hi'}, {right: 'Hi'}],
  ['a link inside rich text', 'note', text('https://a.example'), text('https://b.example')],
]
// More than one thing changes, and the words show only some of it.
const together: Case[] = [
  ['another document, and weak', 'venue', ref('harbour'), {...ref('library'), _weak: true}, {both: ['Harbour Café · harbour', 'Old Library · library'], also: ['Also changed: Venue · Weak reference (not set) → On']}],
  ['another file with another name, and its url', 'photo', image('1', {url: 'https://old.example/a.jpg'}), image('3'), {both: ['poster.jpg · asset-1', 'cover.jpg · asset-3'], also: ['Also changed: Photo · url https://old.example/a.jpg → (not set)']}],
  ['the hour and the seconds', 'starts', '2027-03-01T18:00:05Z', '2027-03-01T19:00:45Z', {both: [at('2027-03-01T18:00:05Z'), at('2027-03-01T19:00:45Z')], also: []}],
  ['a row and the type', 'host', {_type: 'host', since: '1999'}, {_type: 'band', since: '2001'}, {also: ['Also changed: Host · Type host → band']}],
  ['a row and a hidden key two levels down', 'acts', [turn('a', {stage: ref('harbour'), minutes: 40})], [turn('a', {stage: {...ref('harbour'), _weak: true}, minutes: 50})], {also: ['Also changed: Acts · Stage · Weak reference (not set) → On']}],
  ['one item edited, and another item’s hidden key', 'acts', [turn('a', {minutes: 40}), turn('b', {minutes: 50})], [turn('a', {minutes: 45}), {...turn('b', {minutes: 50}), _type: 'break'}], {also: ['Also changed: Acts · Type act → break']}],
  ['one item edited, and two alike change places', 'acts', [turn('a', {minutes: 40}), turn('b', {minutes: 40}), turn('c', {minutes: 1})], [turn('b', {minutes: 40}), turn('a', {minutes: 40}), turn('c', {minutes: 2})]],
  ['which of two that read the same leaves a list', 'acts', [turn('a', {minutes: 40}), turn('b', {minutes: 40})], [turn('b', {minutes: 40})]],
  ['which of two choices with one title leaves a list', 'pair', ['1', 1], [1]],
  ['a reference replaced in a list, and weak', 'partners', [ref('harbour'), ref('library')], [ref('harbour'), {...ref('harbour-2'), _weak: true}], {also: ['Also changed: Partners · Weak reference (not set) → On']}],
  ['a word and an invisible character', 'note', 'Ja\u200bzz', 'Blues', {also: ['Also changed: note Ja[an invisible character]zz → Blues']}],
  ['the day and the year, which the format leaves out', 'day', '2026-03-01', '2027-03-02', {both: ['1 March · 2026-03-01', '2 March · 2027-03-02'], also: []}],
  ['the day and the year, in a zone of its own', 'doors', '2026-03-01T18:00:00Z', '2027-03-02T18:00:00Z', {both: [expect.stringContaining('· 2026-03-01T18:00:00Z') as unknown as string, expect.stringContaining('· 2027-03-02T18:00:00Z') as unknown as string], also: []}],
  ['a new item in a list, and weak', 'partners', [{...ref('harbour'), _key: 'a'}], [{...ref('harbour'), _key: 'a'}, {...ref('library'), _key: 'b', _weak: true}], {also: ['Also changed: Partners · Weak reference (not set) → On']}],
  ['a new row, and weak', 'host', {since: '1999'}, {since: '1999', place: {...ref('harbour'), _weak: true}}, {also: ['Also changed: Host · Host place · Weak reference (not set) → On']}],
  ['another document, in an item whose key is the old one’s id', 'partners', [{...ref('harbour'), _key: 'harbour'}], [{...ref('library'), _key: 'harbour'}], {also: []}],
  ['another document, in an item whose key is the new one’s id', 'partners', [{...ref('harbour'), _key: 'library'}], [{...ref('library'), _key: 'library'}], {also: []}],
  ['another picture, whose key is the old one’s id', 'other', [{_key: '1', _type: 'image', assetId: '1', url: 'https://old.example/a'}], [{_key: '1', _type: 'image', assetId: '3', url: 'https://old.example/a'}], {also: []}],
  ['a word and a non-breaking space', 'note', 'Jazz\u00a0night', 'Blues night', {also: ['Also changed: note Jazz [a non-breaking space] night → Blues night']}],
  ['a whole list of ids to references', 'partners', ['harbour', 'library'], [ref('harbour'), ref('library')], {also: ['Also changed: Partners stored as the id alone → stored as a reference (×2)']}],
  ['a section’s type and its text', 'page', [{_key: 'a', _type: 'hero', text: 'Hi'}], [{_key: 'a', _type: 'quoteBlock', text: 'Ho'}], {both: ['(list)', 'Changed: place 1Hero TextHi → Quote TextHo'], also: []}],
  ['a section’s type under two names of one member, and its text', 'page', [{_key: 'a', _type: 'quote', text: 'Hi'}], [{_key: 'a', _type: 'quoteBlock', text: 'Ho'}], {also: ['Also changed: Page · Type quote → quoteBlock']}],
  ['a value moved between two fields with one title, and another field', 'twins', {left: 'Hi', since: '1999'}, {right: 'Hi', since: '2001'}, {both: ['Side (left)HiSince1999', 'Side (right)HiSince2001'], also: []}],
  ['a word and a control character', 'note', 'Jazz night', 'Jazz\u0007 day', {also: ['Also changed: note Jazz night → Jazz[an invisible character] day']}],
  ['another number, and now a text', 'seats', 5, '6', {also: ['Also changed: Seats 5 (number) → 6 (text)']}],
]
const looks = (s: string | null) => s!.normalize('NFC').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim()
describe.each([['one thing changes', cases], ['more than one thing changes', together]])('%s, and all of it is said', (kind, all) => {
  it.each(all)('%s', async (_, path, before, after, said) => {
    await show(before === undefined ? {} : {[path]: before}, {[path]: after})
    const [b, a] = both(path)
    if (kind === 'more than one thing changes' && !said) expect(lines(path)).toHaveLength(1)
    if (looks(b!) === looks(a!)) expect(lines(path).length).toBeGreaterThan(0)
    for (const line of change(path).querySelectorAll('.publish-review-also')) expect(looks(line.querySelector('del')!.textContent)).not.toBe(looks(line.querySelector('ins')!.textContent))
    if (said?.both) expect([b, a]).toEqual(said.both)
    if (said?.also) expect(lines(path)).toEqual(said.also)
    expect(publish().disabled).toBe(false)
  })
})

const waits = (id: string, more = {}) => ({...ref(id), _weak: true, _strengthenOnPublish: {type: 'place'}, ...more})
it('an ordinary pick, a duplicate and an emoji get no extra line', async () => {
  await show(
    {venue: 'harbour', weakly: ref('harbour'), partners: [ref('harbour')], page: [{_key: 'a', _type: 'hero', text: 'Hi'}], note: 'Jazz', body: text('https://a.example'), host: {place: 'harbour', since: '1999'}},
    {venue: waits('attic'), weakly: {...ref('library'), _weak: true}, partners: [waits('attic', {_key: 'n'})], page: [{_key: 'a', _type: 'hero', text: 'Hi'}, {_key: 'b', _type: 'hero', text: 'Hi'}], note: 'Jazz \u2764\ufe0f \u{1f468}\u200d\u{1f469}\u200d\u{1f467}', body: [{...text('https://a.example')[0], markDefs: [], children: [{_type: 'span', _key: 'b', text: 'Tickets ', marks: []}]}], host: {place: ref('library'), since: '1999'}},
  )
  expect([...node.querySelectorAll('.publish-review-also')].map((x) => x.textContent)).toEqual([])
  expect(node.querySelectorAll('.publish-review-changes li[data-path]')).toHaveLength(7)
})

it('a weak pick that the field does not ask for is told, and one that waits for no draft', async () => {
  await show({venue: 'harbour', guest: 'harbour'}, {venue: {...ref('library'), _weak: true}, guest: waits('library')})
  expect(lines('venue')).toEqual(['Also changed: Venue · Weak reference (not set) → On'])
  expect(lines('guest')).toEqual(['Also changed: Guest · Weak reference (not set) → On', 'Also changed: Guest · Becomes strong when that document is published (not set) → On'])
})

it('a strength no ordinary pick gives is told when another document is picked too', async () => {
  await show({weakly: {...ref('harbour'), _weak: true}, venue: waits('attic'), guest: {...ref('harbour'), _weak: true}}, {weakly: 'library', venue: {...ref('library'), _weak: true}, guest: 'library'})
  expect(lines('weakly')).toEqual(['Also changed: Weakly · Weak reference On → (not set)'])
  expect(lines('venue')).toEqual(['Also changed: Venue · Becomes strong when that document is published On → (not set)'])
  expect(lines('guest')).toEqual(['Also changed: Guest · Weak reference On → (not set)'])
})

it('from a draft to a published document is an ordinary pick', async () => {
  await show({venue: waits('attic'), partners: [waits('attic', {_key: 'a'})], guest: waits('attic')}, {venue: ref('library'), guest: 'library', partners: [{...ref('library'), _key: 'a'}]})
  expect([...lines('venue'), ...lines('partners'), ...lines('guest')]).toEqual([])
})

describe('what does not show is said in words, with the words around it', () => {
  const long = 'An evening with three bands by the sea.'
  it.each([
    ['an extra space', long, long.replace('with ', 'with  '), 'note …with three… → …with [an extra space] three…'],
    ['three of them', long, long.replace('with ', 'with    '), 'note …with three… → …with [3 extra spaces] three…'],
    ['one at the end', 'Jazz', 'Jazz ', 'note Jazz → Jazz [an extra space]'],
    ['one taken away', ' Jazz', 'Jazz', 'note [an extra space] Jazz → Jazz'],
    ['a line break at the end', 'Jazz', 'Jazz\n', 'note Jazz → Jazz[a line break]'],
    ['a tab', 'Jazz night', 'Jazz\tnight', 'note Jazz night → Jazz [a tab] night'],
    ['an accent in two parts', 'Caf\u00e9', 'Cafe\u0301', 'note Caf\u00e9 → Caf\u00e9[a letter stored in two parts]'],
    ['far into a long change', 'x', `${'word '.repeat(60)}soft\u00adhyphen${' word'.repeat(60)}`, 'note x → …soft[an invisible character]hyphen…'],
  ])('%s', async (_, before, after, line) => {
    await show({note: before}, {note: after})
    expect(lines('note')).toEqual([`Also changed: ${line}`])
  })
  // No line says the same on both sides: how many, else the characters' own numbers.
  it.each([
    ['one line break more', 'Jazz\n', 'Jazz\n\n', 'Jazz[a line break] → Jazz[2 line breaks]'],
    ['one invisible character more', 'Ja\u200bzz', 'Ja\u200b\u200bzz', 'Ja[an invisible character]zz → Ja[2 invisible characters]zz'],
    ['one invisible character for another', 'Ja\u200bzz', 'Ja\u200czz', 'Ja[an invisible character, U+200B]zz → Ja[an invisible character, U+200C]zz'],
    ['one hard blank for another', 'a\u00a0b', 'a\u202fb', 'a [a non-breaking space, U+00A0] b → a [a non-breaking space, U+202F] b'],
    ['two accents in another order', 'q\u0307\u0323', 'q\u0323\u0307', undefined],
    ['hidden letters after an emoji, and a word', 'Hi', 'Hey \u{1f600}\u{e0041}\u{e0042}', 'Hi → Hey \u{1f600}[2 invisible characters]'],
    ['a cleared text', 'Ja\u200bzz', '', 'Ja[an invisible character]zz → (empty text)'],
    ['a cleared list', ['Ja\u200bzz'], [], 'Ja[an invisible character]zz → (empty list)'],
    ['a text of blanks in a list', [' '], [], '[an extra space] → (empty list)'],
    ['a text that was empty', '', 'Ja\u200bzz', '(empty text) → Ja[an invisible character]zz'],
  ])('%s', async (_, before, after, line) => {
    await show({note: before}, {note: after})
    const [only] = change('note').querySelectorAll('.publish-review-also')
    expect(only!.querySelector('del')!.textContent!.normalize('NFC')).not.toBe(only!.querySelector('ins')!.textContent!.normalize('NFC'))
    if (line) expect(lines('note')).toEqual([`Also changed: note ${line}`])
  })
  it('a cleared list in Norwegian', async () => {
    await show({note: ['Ja\u200bzz']}, {note: []}, 'nb-NO')
    expect(lines('note')).toEqual(['Også endret: note Ja[et usynlig tegn]zz → (tom liste)'])
  })
  it('a hidden key that holds only a blank', async () => {
    await show({other: {_note: ' '}}, {other: {_note: 'a'}})
    expect(lines('other')).toEqual(['Also changed: other · _note [an extra space] → a'])
  })
  it('a flag of a region is one emoji, its letters its own', async () => {
    await show({note: 'Hi'}, {note: 'Hey \u{1f3f4}\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}'})
    expect(lines('note')).toEqual([])
  })
  it('what a pick waits for, when that is what changed', async () => {
    await show({guest: waits('attic')}, {guest: waits('attic', {_strengthenOnPublish: {type: 'stay'}})})
    expect(lines('guest')).toEqual(['Also changed: Guest · Becomes strong when that document is published type: place → type: stay'])
  })
  it('in rich text only the piece that changed, not the whole of it', async () => {
    const rich = (words: string) => [{_type: 'block', _key: 'a', children: [{_type: 'span', _key: 'b', text: 'Tickets at the door.', marks: []}]}, {_type: 'block', _key: 'c', children: [{_type: 'span', _key: 'd', text: words, marks: []}]}]
    await show({body: rich(long)}, {body: rich(long.replace('with ', 'with  '))})
    expect(lines('body')).toEqual(['Also changed: body …with three… → …with [an extra space] three…'])
  })
  it('in Norwegian', async () => {
    await show({note: long}, {note: long.replace('with ', 'with  ').replace('sea', 'se\u200ba')}, 'nb-NO')
    expect(lines('note')).toEqual(['Også endret: note …with three bands by the sea. → …with [et ekstra mellomrom] three bands by the se[et usynlig tegn]a.'])
  })
})

it('a time in the field’s own zone that says all of it stands alone', async () => {
  await show({}, {closes: '2027-03-01T18:00:00Z'})
  expect(result('closes')).toMatch(/^2027-03-01 13:00 \([^·]*\)$/)
})

it('ordinary edits get no extra line', async () => {
  await show(
    {title2: 'Jazz', venue: ref('harbour'), acts: [turn('a', {minutes: 40}), turn('b', {minutes: 50})], partners: [{...ref('harbour'), _key: 'x'}], photo: image('1'), starts: '2027-03-01T18:00:00Z', open: true, mood: 'calm-01', body: text('https://a.example')},
    {title2: 'Blues', venue: ref('library'), acts: [turn('c', {minutes: 10}), turn('b', {minutes: 55}), turn('a', {minutes: 40})], partners: [{...ref('library'), _key: 'y'}, {...ref('harbour'), _key: 'x'}], photo: image('2'), starts: '2027-03-02T18:00:00.000Z', open: false, mood: 'other', body: text('https://b.example'), seats: 5},
  )
  expect([...node.querySelectorAll('.publish-review-also')].map((x) => x.textContent)).toEqual([])
  expect(node.querySelectorAll('.publish-review-changes li[data-path]')).toHaveLength(10)
})

it('what is new says what its words leave out', async () => {
  await show({}, {
    venue: {...ref('harbour'), _weak: true, note: 'By the sea'}, day: '2027-03-01', starts: '2027-03-01T18:00:05Z', note: 'Ja\u200bzz', partners: [{...ref('library'), _key: 'a', _weak: true}],
    page: [{_key: 'a', _type: 'hero', text: 'Hi'}, {_key: 'b', _type: 'quoteBlock', text: 'Ho'}, {_key: 'c', _type: 'bare', text: 'He'}, {_key: 'd', _type: 'gallery', text: 'Ha'}],
  })
  expect(result('venue')).toBe('Harbour Café · harbournoteBy the sea')
  expect(lines('venue')).toEqual(['Also changed: Venue · Weak reference (not set) → On'])
  expect(result('day')).toBe('1 March · 2027-03-01')
  expect(lines('day')).toEqual([])
  expect(result('starts')).toBe(at('2027-03-01T18:00:05Z'))
  expect(lines('note')).toEqual(['Also changed: note (not set) → Ja[an invisible character]zz'])
  expect(lines('partners')).toEqual(['Also changed: Partners · Weak reference (not set) → On'])
  expect([...node.querySelectorAll('.publish-review-result [data-path="page"] li > strong')].map((x) => x.textContent!.trim())).toEqual(['Hero', 'Quote', 'bare', 'gallery'])
  expect(lines('page')).toEqual([])
})

it('a slug and a crop in words, in both languages', async () => {
  const photo = {...image('1'), crop: {_type: 'sanity.imageCrop', top: 0.1, bottom: 0, left: 0.07, right: 0.123456}, hotspot: {_type: 'sanity.imageHotspot', x: 0.5, y: 0.5, width: 1, height: 1}}
  await show({}, {address: {_type: 'slug', current: 'jazz-night'}, photo})
  expect(result('address')).toBe('jazz-night')
  expect(result('photo')).toContain('CropTop10 %Bottom0 %Left7 %Right12.35 % · 0.123456')
  expect(result('photo')).toContain('HotspotFrom the left50 %From the top50 %Width100 %Height100 %')
  expect([...lines('address'), ...lines('photo')]).toEqual([])
  again()
  await show({}, {photo}, 'nb-NO')
  expect(result('photo')).toContain('BeskjæringØverst10 %Nederst0 %Venstre7 %')
})

it('Publish selected’s review says it too, in Norwegian', async () => {
  await draw(createElement(BulkPublishReviewDialog, {reviews: [{name: 'Concert', review: review({venue: ref('harbour')}, {venue: {...ref('harbour-2'), _weak: true}})}], canPublish: true, onAnswer: () => {}}), 'nb-NO')
  expect(node.querySelector('li[data-path="venue"] ins')!.textContent).toBe('Harbour Café · harbour-2')
  expect(node.querySelector('li[data-path="venue"] .publish-review-also')!.textContent).toBe('Også endret: Venue · Svak referanse (ikke satt) → På')
})

describe('a title is shown only when Barkpark has allowed it for this review', () => {
  /** The editor saw it a moment ago: the browser has it, and so has the studio's server. */
  const seen = (id: string, title?: string) => {
    const doc = {...DOCS.find((d) => d._publishedId === id)!, ...(title && {title})}
    for (const key of ['doc', 'doc-any']) qc.setQueryData([key, id], doc)
    core.shared.set(`/v1/data/doc/stage/place/${id}?perspective=drafts`, doc)
  }
  it.each([['venue', 'one type'], ['guest', 'several types'], ['gone', 'a field the schema lacks']])('%s: never the one read a moment ago (%s)', async (path) => {
    seen('secret')
    const answer = holdAnswers()
    await show({[path]: ref('secret')}, {[path]: ref('library')})
    expect(both(path)).toEqual(['Loading… · secret', 'Loading… · library'])
    await answer()
    expect(both(path)).toEqual(['Not found, or you do not have access · secret', 'Old Library · library'])
    expect(node.textContent).not.toContain('Secret Bunker')
  })

  it('nor through another reference', async () => {
    seen('secret')
    await show({}, {stay: ref('stay-3')})
    expect(node.textContent).not.toContain('Secret Bunker')
  })

  it.each(['venue', 'guest', 'gone'])('%s: a document read a moment ago is asked for again, once', async (path) => {
    seen('harbour', 'Its old name')
    await show({}, {[path]: ref('harbour')})
    expect(result(path)).toBe('Harbour Café · harbour')
    expect(core.asked.filter((p) => p.includes('/place/harbour?'))).toHaveLength(1)
  })

  it('a refused publish starts over: the next review asks again', async () => {
    const stale = vi.fn(async () => { throw new Error('publish 412: {"code":"publish_review_stale"}') })
    const next = {...review({}, {venue: ref('library'), guest: ref('harbour')}), review: 'signed again'}
    await draw(createElement(PublishReviewDialog, {title: 'Concert', prepare: async () => review({}, {venue: ref('library'), guest: ref('harbour')}), refresh: async () => next, confirm: stale, canPublish: true, onClose: () => {}}))
    expect(result('venue')).toBe('Old Library · library')
    core.status.library = 404
    await act_(() => publish().click())
    expect(stale).toHaveBeenCalledTimes(1)
    expect(result('venue')).toBe('Not found, or you do not have access · library')
    expect(node.textContent).not.toContain('Old Library')
  })
})

describe.each([['venue', 'one type'], ['guest', 'several types'], ['gone', 'a field the schema lacks']])('%s (%s): what a refused or failed read is told as', (path) => {
  it.each([[404, 'deleted', 'Not found, or you do not have access · deleted'], [403, 'refused', 'You do not have access · refused'], [500, 'broken', 'Could not load the document · broken']])('%i', async (_, id, words) => {
    await show({}, {[path]: ref(id)})
    expect(result(path)).toBe(words)
  })
})

it('Publish waits while a value still says Loading…, and a failed read does not stop it', async () => {
  const answer = holdAnswers()
  await show({}, {partners: [ref('harbour'), ref('broken')]})
  expect(result('partners')).toContain('Loading…')
  expect(publish().disabled).toBe(true)
  await act_(() => publish().click())
  expect(confirmed).not.toHaveBeenCalled()
  await answer()
  expect(result('partners')).toBe('Harbour Café · harbourCould not load the document · broken')
  expect(publish().disabled).toBe(false)
  await act_(() => publish().click())
  expect(confirmed).toHaveBeenCalledTimes(1)
})

it('no picture while its name is still being read', async () => {
  let go!: () => void
  const held = new Promise<void>((r) => (go = r))
  vi.stubGlobal('fetch', async () => (await held, Response.json({name: 'poster.jpg'})))
  await show({}, {photo: image('1')})
  expect(result('photo')).toBe('Loading… · asset-1')
  expect(node.querySelector('.publish-review img')).toBeNull()
  expect(publish().disabled).toBe(true)
  go()
  await settle()
  expect(node.querySelectorAll('.publish-review img')).not.toHaveLength(0)
  expect(publish().disabled).toBe(false)
})

it('Publish waits for a document in a picture’s other fields', async () => {
  const answer = holdAnswers()
  await show({}, {banner: image('1', {place: ref('harbour')})})
  expect(result('banner')).toContain('poster.jpg')
  expect(result('banner')).toContain('Loading…')
  expect(publish().disabled).toBe(true)
  await answer()
  expect(result('banner')).toBe('poster.jpg · asset-1PlaceHarbour Café · harbour')
  expect(publish().disabled).toBe(false)
})

it('a list of references to several types reads each by its title, without a type before it', async () => {
  await show({}, {guests: [ref('harbour'), ref('stay-1'), 'library']})
  expect([...node.querySelectorAll('.publish-review-result [data-path="guests"] li')].map((x) => x.textContent)).toEqual(['Harbour Café · harbour', 'Harbour Café · stay-1', 'Old Library · library'])
  expect(lines('guests')).toEqual([])
})

it('Publish selected waits too', async () => {
  const answer = holdAnswers()
  await draw(createElement(BulkPublishReviewDialog, {reviews: [{name: 'Concert', review: review({}, {venue: ref('harbour')})}], canPublish: true, onAnswer: () => {}}))
  const button = node.querySelector<HTMLButtonElement>('[data-testid="bulk-publish-review-confirm"]')!
  expect(button.disabled).toBe(true)
  await answer()
  expect(button.disabled).toBe(false)
})

describe('ten seconds, for the whole window', () => {
  const open = async (after: Record<string, unknown>) => {
    vi.useFakeTimers()
    await show({}, after)
    await pass(100)
  }
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= 50) await act(async () => void (await vi.advanceTimersByTimeAsync(Math.min(50, left))))
  }

  it('many reads that never answer: after ten seconds their ids are shown and Publish is active', async () => {
    core.hold = new Promise(() => {})
    await open({partners: Array.from({length: 30}, (_, i) => ref(`p${i}`)), photo: image('1')})
    await pass(9_000)
    expect(publish().disabled).toBe(true)
    await pass(1_000)
    expect(publish().disabled).toBe(false)
    expect(node.textContent).not.toContain('Loading…')
    expect(result('partners')).toContain('Could not load the document · p29')
    expect(result('photo')).toBe('asset-1')
  })

  it('answers that trickle in do not move the limit', async () => {
    const wait: (() => void)[] = []
    Object.defineProperty(core, 'hold', {configurable: true, get: () => new Promise<void>((r) => wait.push(r)), set: () => {}})
    try {
      await open({partners: DOCS.slice(0, 5).map((d) => ref(d._publishedId as string)).concat(Array.from({length: 30}, (_, i) => ref(`p${i}`)))})
      for (let s = 1; s <= 9; s++) {
        wait.shift()?.()
        await pass(1_000)
        expect(publish().disabled).toBe(true)
      }
      wait.shift()?.()
      await pass(1_000)
      expect(publish().disabled).toBe(false)
      expect(node.textContent).not.toContain('Loading…')
    } finally {
      Object.defineProperty(core, 'hold', {configurable: true, writable: true, value: null})
    }
  })

  it('an answer after that changes nothing', async () => {
    let go!: () => void
    core.hold = new Promise((r) => (go = r))
    await open({venue: ref('harbour')})
    await pass(10_000)
    go()
    await pass(200)
    act(() => redraw())
    expect(result('venue')).toBe('Could not load the document · harbour')
  })
})

it('a content model that fails to load does not stop the publish: values as they are stored', async () => {
  core.model = false
  await show({}, {mood: 'calm-01', gone: ref('harbour')})
  expect(result('mood')).toBe('calm-01')
  expect(result('gone')).toBe('Harbour Café · harbour')
  expect(publish().disabled).toBe(false)
})

it('until the content model has come, Publish waits', async () => {
  const model = vi.spyOn(schemasQuery as unknown as {queryFn: () => Promise<unknown>}, 'queryFn').mockReturnValue(new Promise(() => {}))
  await show({}, {mood: 'calm-01'})
  expect(publish().disabled).toBe(true)
  model.mockRestore()
})

it('a title from a draft says so, also through another document', async () => {
  await show({}, {venue: ref('attic'), stay: ref('stay-4')})
  expect(result('venue')).toBe('New Attic (draft) · attic')
  expect(result('stay')).toBe('New Attic (draft) · stay-4')
  again()
  await show({}, {venue: ref('attic')}, 'nb-NO')
  expect(result('venue')).toBe('New Attic (utkast) · attic')
})

describe('a changed list, item by item', () => {
  const page = (...items: [key: string, type: string, text: string][]) => items.map(([_key, _type, text]) => ({_key, _type, text}))
  const abc = page(['a', 'hero', 'What is on'], ['b', 'quote', 'The best night of the year'], ['c', 'bare', 'How to get here'])
  const said = (path = 'page') => [...change(path).querySelectorAll(':scope > .publish-review-pair > .publish-review-list > li')].map((x) => x.textContent!.replace(/\s+/g, ' ').trim())
  const same = (path = 'page') => change(path).querySelector(':scope > .publish-review-pair > .publish-review-same')?.textContent
  const of = async (before: unknown, after: unknown, path = 'page', locale?: 'en' | 'nb-NO') => {
    await show({[path]: before}, {[path]: after}, locale)
    return said(path)
  }

  it('one item removed: only that one, and how many are the same', async () => {
    expect(await of(abc, [abc[0], abc[2]])).toEqual(['Removed: Quote · The best night of the year'])
    expect(same()).toBe('2 others are unchanged')
    expect(lines('page')).toEqual([])
    expect([...node.querySelectorAll('.publish-review-result [data-path="page"] li')]).toHaveLength(2)
  })

  it('in Norwegian', async () => {
    expect(await of(abc, [abc[2], abc[0]], 'page', 'nb-NO')).toEqual(['Fjernet: Quote · The best night of the year', 'Flyttet: Hero · What is on, fra plass 1 til 2'])
    again()
    expect(await of(abc, [abc[2], abc[0], abc[1]], 'page', 'nb-NO')).toEqual(['Flyttet: bare · How to get here, fra plass 3 til 1'])
    expect(same()).toBe('2 andre er uendret')
  })

  it('added in the middle says where, added last does not', async () => {
    const extra = page(['d', 'hero', 'Tickets'])[0]
    expect((await of(abc, [abc[0], extra, abc[1], abc[2]]))[0]).toMatch(/^Added at place 2: Hero · Tickets/)
    again()
    expect((await of(abc, [...abc, extra]))[0]).toMatch(/^Added: Hero · Tickets/)
    expect(same()).toBe('3 others are unchanged')
  })

  it('a changed item: its name, then only the fields that changed', async () => {
    const turn = (key: string, minutes: number, stage: string) => ({_key: key, _type: 'act', stage: ref(stage), minutes})
    expect(await of([turn('a', 40, 'harbour'), turn('b', 50, 'library')], [turn('a', 40, 'harbour'), turn('b', 55, 'library')], 'acts')).toEqual(['Changed: Old Library, place 2Minutes50 → 55'])
    expect(same('acts')).toBe('1 other is unchanged')
  })

  it('a field gone from an item and one that is new', async () => {
    expect(await of([{_key: 'a', _type: 'act', minutes: 40}, {_key: 'b', _type: 'act', minutes: 1}], [{_key: 'a', _type: 'act', stage: ref('harbour')}, {_key: 'b', _type: 'act', minutes: 1}], 'acts')).toEqual(['Changed: place 1MinutesRemoved: 40StageAdded: Harbour Café · harbour'])
  })

  it('moved and changed at once says both, and those that only shifted are not listed', async () => {
    const [a, b, c] = abc as [typeof abc[0], typeof abc[0], typeof abc[0]]
    expect(await of([a, b, c], [{...c, text: 'The way here'}, a, b])).toEqual(['Changed: bare, place 1TextHow to get here → The way here', 'Moved: bare · The way here, from place 3 to 1'])
    expect(same()).toBe('2 others are unchanged')
  })

  it('never says that one of two alike moved', async () => {
    const twins = page(['a', 'hero', 'Tickets'], ['b', 'quote', 'Hi'], ['c', 'hero', 'Tickets'])
    expect(await of(twins, [twins[1], twins[0], twins[2]])).toEqual(['The order has changed'])
    expect(same()).toBe('Nothing else has changed in them')
    again()
    expect(await of(twins, [twins[2], twins[1], twins[0]])).toEqual(['The order has changed'])
    again()
    expect(await of(['Jazz', 'Jazz', 'Folk', 'Blues'], ['Jazz', 'Folk', 'Blues'], 'note')).toEqual([expect.stringMatching(/^Removed from place [12]: Jazz$/)])
  })

  it('a list turned around', async () => {
    expect(await of(abc, [...abc].reverse())).toEqual(['The order has changed'])
    expect(same()).toBe('Nothing else has changed in them')
  })

  it('without keys, and much changed: the two versions side by side, as before', async () => {
    expect(await of(['Jazz', 'Folk', 'Rock'], ['Blues', 'Soul', 'Rock'], 'note')).toEqual([])
    expect(both('note')).toEqual(['JazzFolkRock', 'BluesSoulRock'])
    again()
    expect(await of(abc, page(['x', 'hero', 'What is on'], ['y', 'bare', 'Elsewhere']))).toEqual([])
    expect(both('page')[0]).toContain('The best night of the year')
  })

  it('without keys, two that changed places are known by what they hold', async () => {
    expect(await of(['Soul', 'Jazz', 'Folk', 'Rock', 'Blues'], ['Blues', 'Jazz', 'Folk', 'Rock', 'Soul'], 'note')).toEqual(['Moved: Blues, from place 5 to 1', 'Moved: Soul, from place 1 to 5'])
  })

  it('while a title is still being read, both versions stand as they are', async () => {
    const answer = holdAnswers()
    expect(await of([{...ref('harbour'), _key: 'a'}], [{...ref('harbour'), _key: 'a'}, {...ref('library'), _key: 'b'}], 'partners')).toEqual([])
    expect(both('partners')[1]).toContain('Loading…')
    await answer()
    expect(said('partners')).toEqual(['Added: Old Library · library'])
  })

  it('without keys, and little changed', async () => {
    expect(await of(['Jazz', 'Folk', 'Rock'], ['Jazz', 'Blues', 'Rock'], 'note')).toEqual(['Changed: place 2Folk → Blues'])
    expect(same('note')).toBe('2 others are unchanged')
  })

  it('an item where only something no word shows has changed is named, and told below', async () => {
    expect(await of([{...ref('harbour'), _key: 'a'}, {...ref('library'), _key: 'b'}], [{...ref('harbour'), _key: 'a', _weak: true}, {...ref('library'), _key: 'b'}], 'partners')).toEqual(['Changed: Harbour Café, place 1'])
    expect(same('partners')).toBe('1 other is unchanged')
    expect(lines('partners')).toEqual(['Also changed: Partners · Weak reference (not set) → On'])
  })

  it('an item whose type changed is shown whole', async () => {
    expect(await of(abc, [{...abc[0]!, _type: 'quote'}, abc[1], abc[2]])).toEqual(['Changed: What is on, place 1Hero TextWhat is on → Quote TextWhat is on'])
  })

  it('a list inside a section, and inside an object', async () => {
    const section = (tags: string[]) => [{_key: 'a', _type: 'gallery', title: 'Hall', tags}, {_key: 'b', _type: 'gallery', title: 'Quay', tags: []}]
    expect(await of(section(['Jazz', 'Folk']), section(['Jazz', 'Folk', 'Blues']), 'other')).toEqual(['Changed: gallery · Hall, place 1tagsAdded: Blues2 others are unchanged'])
    again()
    await show({other: {name: 'Hall', tags: ['Jazz', 'Folk']}}, {other: {name: 'Hall', tags: ['Jazz']}})
    expect(change('other').querySelector('.publish-review-pair')!.textContent).toBe('tagsRemoved: Folk1 other is unchanged')
  })

  it('a long item is cut, and all of it is one press away', async () => {
    const long = 'word '.repeat(60).trim()
    const [removed] = await of([...abc, {_key: 'd', _type: 'hero', text: long}], abc)
    const [short, all] = removed!.split(' Show everything')
    expect(short!.length).toBeLessThan(100)
    expect(short).toMatch(/word…$/)
    expect(all).toContain(long)
  })

  it('“Vis alt” only where there is more to see, beside the struck-out words and not among them', async () => {
    const two = [{_key: 'a', _type: 'x', by: 'Kari', words: 'Hi'}, {_key: 'b', _type: 'x', by: 'Ola'}]
    const removed = async (item: object, locale?: 'nb-NO') => {
      again()
      return (await of([{_key: 'a', _type: 'x', ...item}, two[1]], [two[1]], 'other', locale))[0]
    }
    expect(await removed({by: 'Kari'}, 'nb-NO')).toBe('Fjernet: x · Kari')
    expect(await removed({tags: ['Jazz', 'Folk']}, 'nb-NO')).toBe('Fjernet: x · Jazz · Folk')
    // The words of several fields, a switch, a number or a picture leave out what they are.
    expect(await removed({by: 'Kari', words: 'Hi'}, 'nb-NO')).toBe('Fjernet: x · Kari · Hi Vis altx byKariwordsHi')
    expect(await removed({wide: true}, 'nb-NO')).toBe('Fjernet: x · På Vis altx widePå')
    expect(await removed({count: 3})).toBe('Removed: x · 3 Show everythingx count3')
    expect(await removed({picture: {_type: 'image', assetId: '1'}})).toMatch(/^Removed: x · .+ Show everythingx picture/)
    again()
    const venue = [{_key: 'a', _type: 'act', stage: 'harbour'}, {_key: 'b', _type: 'act', minutes: 1}]
    expect(await of(venue, venue.slice(1), 'acts')).toEqual(['Removed: Harbour Café Show everythingStageHarbour Café · harbour'])
    again()
    const acts = [{_key: 'a', _type: 'act', stage: ref('harbour'), minutes: 40}, {_key: 'b', _type: 'act', minutes: 1}]
    expect(await of(acts, acts.slice(1), 'acts', 'nb-NO')).toEqual(['Fjernet: Harbour Café · 40 Vis altStageHarbour Café · harbourMinutes40'])
    const details = change('acts').querySelector('details')!
    expect(details.hasAttribute('open')).toBe(false)
    expect(details.closest('del')).toBeNull()
    expect(change('acts').querySelector('del')!.textContent).toBe('Harbour Café · 40')
  })

  it('without keys, one gone and one new are never said to have moved', async () => {
    expect(await of(['Jazz', 'Folk', 'Rock'], ['Folk', 'Rock', 'Blues'], 'note')).toEqual(['Removed: Jazz', 'Added: Blues'])
    expect(same('note')).toBe('2 others are unchanged')
    again()
    expect(await of(['Jazz', 'Folk', 'Rock'], ['Jazz', 'Blues', 'Folk'], 'note')).toEqual(['Removed: Rock', 'Added at place 2: Blues'])
    again()
    // Two new ones where two stood: which was which is not known.
    expect(await of(['A', 'Jazz', 'Folk', 'B', 'C', 'D'], ['A', 'Soul', 'Blues', 'B', 'C', 'D'], 'note')).toEqual(['Removed: Jazz', 'Removed: Folk', 'Added at place 2: Soul', 'Added at place 3: Blues'])
    again()
    expect(await of(['Jazz', 'Folk', 'Rock'], ['Jazz', 'Folk', 'Blues'], 'note')).toEqual(['Changed: place 3Rock → Blues'])
  })

  it('nothing moves from a place to the same place', async () => {
    expect(await of(abc, [abc[2], abc[1]])).toEqual(['Removed: Hero · What is on', 'Moved: bare · How to get here, from place 3 to 1'])
    again()
    // Two new ones before it: it keeps its place, though it passed two others.
    const [a, b, x, c, d, n, m] = page(['a', 'hero', 'A'], ['b', 'hero', 'B'], ['x', 'hero', 'X'], ['c', 'hero', 'C'], ['d', 'hero', 'D'], ['n', 'hero', 'N'], ['m', 'hero', 'M'])
    expect(await of([a, b, x, c, d], [n, m, x, a, b, c, d])).toEqual(['Added at place 1: Hero · N', 'Added at place 2: Hero · M', 'The order has changed'])
  })

  it('a moved item with no words, and two with the same first words', async () => {
    expect(await of([{_key: 'x', _type: '', text: ' '}, ...abc], [...abc.slice(0, 2), {_key: 'x', _type: '', text: ' '}, abc[2]], 'other')).toEqual(['Moved: from place 1 to 3'])
    again()
    const [first, second] = [{_key: '1', _type: 'x', a: 'Hi', b: 'Kari'}, {_key: '2', _type: 'x', a: 'Hi', b: 'Ola'}]
    expect(await of([first, second, ...abc], [second, ...abc, first], 'other')).toEqual(['Moved: x · Hi · Kari, from place 1 to 5'])
  })

  it('fields stored in another order are no change', async () => {
    const item = (_key: string, title: string, link: object) => ({_key, _type: 'x', title, link})
    const other = item('b', 'B', {})
    expect(await of([item('a', 'Old', {to: 'a', label: 'Here'}), other], [item('a', 'New', {label: 'Here', to: 'a'}), other], 'other')).toEqual(['Changed: x, place 1titleOld → New'])
  })

  it('an emoji is never cut in two', async () => {
    const [removed] = await of(['Hi' + '👩‍👩‍👧'.repeat(30), 'Jazz', 'Folk'], ['Jazz', 'Folk'], 'note')
    expect(removed!.split(' Show everything')[0]).toMatch(/^Removed: Hi(👩‍👩‍👧)+…$/u)
  })

  it('two items with one key are not told apart by it', async () => {
    const [a, b, c] = [{_key: 'k', _type: 'x', by: 'Kari'}, {_key: 'k', _type: 'x', by: 'Ola'}, {_key: 'c', _type: 'x', by: 'Per'}]
    expect(await of([a, b, c], [b, c], 'other')).toEqual(['Removed: x · Kari'])
  })

  it('one change is told as one, and both versions of a field are named', async () => {
    await show({page: abc}, {page: [abc[0], {...abc[1]!, text: 'Another'}, abc[2]]})
    expect(node.textContent).toContain('1 change since the last publish. It may have been made by someone other than you.')
    expect([...change('page').querySelectorAll('.publish-review-list del, .publish-review-list ins')].map((x) => x.getAttribute('aria-label'))).toEqual(['Published', 'Will be published'])
  })

  it('rich text in a removed item reads as its words', async () => {
    const [removed] = await of([{_key: 'a', _type: 'x', body: text('https://a.example')}, {_key: 'b', _type: 'x', body: null}], [{_key: 'b', _type: 'x', body: null}], 'other')
    expect(removed).toMatch(/^Removed: x · Tickets Show everything/)
  })

  it('Publish selected’s review shows it the same way', async () => {
    await draw(createElement(BulkPublishReviewDialog, {reviews: [{name: 'Concert', review: review({page: abc}, {page: abc.slice(1)})}], canPublish: true, onAnswer: () => {}}))
    expect(change('page') ?? node.querySelector('li[data-path="page"]')).not.toBeNull()
    expect(node.querySelector('li[data-path="page"] .publish-review-list')!.textContent).toMatch(/^Removed: Hero · What is on/)
  })
})

it('hidden letters after a black flag are told, but not those of a real flag', async () => {
  const letters = (s: string) => [...s].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join('')
  await show({note: 'Hi'}, {note: `Hey \u{1f3f4}${letters('hidden')}`})
  expect(lines('note')).toEqual(['Also changed: note Hi → Hey \u{1f3f4}[6 invisible characters]'])
  for (const flag of ['gbeng', 'gbsct', 'gbwls']) {
    again()
    await show({note: 'Hi'}, {note: `Hey \u{1f3f4}${letters(flag)}\u{e007f}`})
    expect(lines('note')).toEqual([])
  }
})

it('Korean stored in parts, alone: every character that changed by its number', async () => {
  await show({note: '\ud55c'}, {note: '\u1112\u1161\u11ab'})
  expect(lines('note')).toEqual(['Also changed: note \ud55c[U+D55C] → \u1112[U+1112]\u1161[U+1161]\u11ab[U+11AB]'])
})

it('the footer’s tight Publish button does not reach the review’s button, which opens inside that footer', () => {
  const css = readFileSync('src/styles.css', 'utf8')
  const tight = /^([^{\n]*) \{ min-height: 25px; padding: 2px 8px 2px 2px;/m.exec(css)![1]!
  node.innerHTML = '<div class="doc-footer"><button class="publish own"></button><span class="publish-tip"><button class="publish own"></button></span><div class="menu-wrap"><button class="publish own"></button></div><div class="dialog publish-review"><footer><button class="publish" id="review"></button></footer></div></div>'
  expect([...node.querySelectorAll('.own')].map((b) => b.matches(tight))).toEqual([true, true, true])
  expect(node.querySelector('#review')!.matches(tight)).toBe(false)
})
