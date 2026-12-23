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
// info route): every read goes through the studio's own functions, with their real staleTime.
const field = (name: string, title: string, type: string, more = {}) => ({name, title, type, ...more})
const venue = field('venue', 'Venue', 'reference', {refType: 'place'})
const schemas = [
  {name: 'place', title: 'Place', fields: [field('title', 'Name', 'string')]},
  // A stay has no title of its own: its list title is its place's.
  {name: 'stay', title: 'Stay', fields: [field('place', 'Place', 'reference', {refType: 'place'})], listPreview: {title: 'place.title'}},
  {name: 'event', title: 'Event', fields: [
    venue,
    field('guest', 'Guest', 'reference', {to: [{type: 'place'}, {type: 'stay'}]}),
    field('stay', 'Stay', 'reference', {refType: 'stay'}),
    field('partners', 'Partners', 'arrayOf', {of: {name: '', type: 'reference', refType: 'place'}}),
    field('host', 'Host', 'composite', {fields: [field('place', 'Host place', 'reference', {refType: 'place'}), field('since', 'Since', 'string')]}),
    field('acts', 'Acts', 'arrayOf', {of: {name: 'act', type: 'composite', fields: [field('stage', 'Stage', 'reference', {refType: 'place'}), field('minutes', 'Minutes', 'number')]}}),
    field('mood', 'Mood', 'select', {options: [{value: 'calm-01', title: 'Calm evening'}, {value: 'calm-02', title: 'Calm evening'}]}),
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
  {_id: 'stay-1', _publishedId: 'stay-1', _type: 'stay', place: {_type: 'reference', _ref: 'harbour'}},
  {_id: 'stay-2', _publishedId: 'stay-2', _type: 'stay', place: {_type: 'reference', _ref: 'harbour-2'}},
  {_id: 'stay-3', _publishedId: 'stay-3', _type: 'stay', place: {_type: 'reference', _ref: 'secret'}},
]
const STATUS: Record<string, number> = {secret: 403, 'secret-2': 403, broken: 500, 'broken-2': 500}

/** Barkpark: its documents, what it refuses, what it was asked, and answers it is holding back. */
const core = vi.hoisted(() => ({docs: new Map<string, Record<string, unknown>>(), status: {} as Record<string, number>, asked: [] as string[], hold: null as Promise<void> | null}))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({validator() { return this }, handler: (fn: unknown) => fn}),
  createMiddleware: () => ({server() { return this }, client() { return this }}),
}))
vi.mock('@tanstack/react-start/server-only', () => ({}))
vi.mock('@tanstack/react-start/server', () => ({getCookie: () => undefined, getRequestHeader: () => undefined, getRequestUrl: () => new URL('https://studio.example/')}))
vi.mock('../src/server/listen', () => ({resumeMark: () => undefined}))
vi.mock('../src/server/schemas', () => ({readSchemas: async () => schemas, readDesk: async () => [], readRest: async () => [], fieldIcons: (fields: unknown) => fields, schemaIcon: () => undefined, STUDIO_TYPES: []}))
vi.mock('../src/server/barkpark', () => ({
  workspaceLocale: vi.fn(), scope: () => ({}), requestToken: () => 'synthetic-token', dataset: () => 'stage',
  bpFetch: async (path: string) => {
    core.asked.push(path)
    if (core.hold) await core.hold
    const url = new URL(path, 'https://core.example')
    const answer = (result: unknown) => Response.json({result})
    if (url.pathname.startsWith('/v2025-02-19/data/query/')) {
      const ids = JSON.parse(url.searchParams.get('$ids')!) as string[]
      return answer([...core.docs.values()].filter((d) => ids.includes(d._id as string)).map(({_id, _type}) => ({_id, _type})))
    }
    if (url.pathname.startsWith('/v1/data/query/')) return answer({documents: []})
    const [type, id] = url.pathname.split('/').slice(-2) as [string, string]
    const doc = core.docs.get(id)
    if (core.status[id]) return Response.json({error: {}}, {status: core.status[id]})
    return doc?._type === type ? answer(doc) : Response.json({error: {}}, {status: 404})
  },
}))
vi.mock('../src/lib/edits', () => ({reasonOf: () => undefined}))
vi.mock('../src/components/FileInput', async () => ({useFileInfo: (await import('../src/lib/file-info')).useFileInfo}))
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
  confirmed.mockClear()
  for (const id of ['1', '2']) files[id] = 'poster.jpg'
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
async function draw(el: ReturnType<typeof createElement>, locale: 'en' | 'nb-NO' = 'en') {
  await act(async () => root.render(createElement(QueryClientProvider, {client: qc, children: createElement(LocaleProvider, {data: {locale, strings: locale === 'en' ? undefined : nb}, children: el})})))
  await settle()
}
const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 5))))
}
const show = (before: Record<string, unknown>, after: Record<string, unknown>, locale?: 'en' | 'nb-NO') =>
  draw(createElement(PublishReviewDialog, {title: 'Concert', prepare: async () => review(before, after), refresh: async () => null, confirm: confirmed, canPublish: true, onClose: () => {}}), locale)
const change = (path: string) => node.querySelector(`.publish-review-changes li[data-path="${path}"]`)!
const result = (path: string) => node.querySelector(`.publish-review-result [data-path="${path}"] dd`)!.textContent
const both = (path: string) => (['del', 'ins'] as const).map((side) => change(path).querySelector(side)!.textContent)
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
const noCode = () => expect(node.textContent).not.toMatch(/_ref|_type|[{}]/)

it('a reference reads as its document’s title, in the old value, the new one and the result', async () => {
  await show({venue: ref('harbour')}, {venue: ref('library')})
  expect(change('venue').querySelector('del')!.textContent).toBe('Harbour Café')
  expect(change('venue').querySelector('ins')!.textContent).toBe('Old Library')
  expect(result('venue')).toBe('Old Library')
  noCode()
})

it('a reference stored as a bare id, and one in a field the schema does not have', async () => {
  await show({}, {venue: 'harbour', gone: ref('library')})
  expect(result('venue')).toBe('Harbour Café')
  expect(result('gone')).toBe('Old Library')
})

it('references in a list, in an object and in a list’s rows', async () => {
  await show({partners: [ref('harbour')]}, {partners: [ref('harbour'), ref('library')], host: {place: ref('harbour'), since: '1999'}, acts: [{_key: 'a', _type: 'act', stage: ref('library'), minutes: 40}]})
  expect([...change('partners').querySelectorAll('ins li')].map((x) => x.textContent)).toEqual(['Harbour Café', 'Old Library'])
  expect(result('host')).toBe('Host placeHarbour CaféSince1999')
  expect(result('acts')).toBe('StageOld LibraryMinutes40')
  noCode()
})

it('a document without a title, a deleted one, a refused one and a failed read say so in Norwegian', async () => {
  await show({}, {partners: [ref('nameless'), ref('deleted'), ref('secret'), ref('broken')]}, 'nb-NO')
  expect([...node.querySelectorAll('.publish-review-result [data-path="partners"] li')].map((x) => x.textContent)).toEqual(['Uten tittel', 'Dokumentet finnes ikke', 'Du har ikke tilgang', 'broken (Kunne ikke laste dokumentet)'])
})

it('a picked option by its title, a yes/no as On or Off, a picture as itself, null in words', async () => {
  await show({open: true}, {open: false, mood: 'calm-01', photo: {_type: 'image', asset: {_type: 'reference', _ref: 'asset-1'}, alt: 'The stage'}, note: null})
  expect(change('open').querySelector('del')!.textContent).toBe('On')
  expect(result('open')).toBe('Off')
  expect(result('mood')).toBe('Calm evening')
  expect(node.querySelector('.publish-review-result img')!.getAttribute('alt')).toBe('The stage')
  expect(result('photo')).toContain('poster.jpg')
  expect(result('note')).toBe('(no value)')
  noCode()
})

it('Publish selected’s review reads the same, its fields by their titles', async () => {
  await draw(createElement(BulkPublishReviewDialog, {reviews: [{name: 'Concert', review: review({venue: ref('harbour')}, {venue: ref('library')})}], canPublish: true, onAnswer: () => {}}))
  const li = node.querySelector('li[data-path="venue"]')!
  expect(li.querySelector('strong')!.textContent).toBe('Venue')
  expect(li.querySelector('ins')!.textContent).toBe('Old Library')
  noCode()
})

// THE RULE: two values that differ in storage never read the same. `more`: also what they must say.
const image = (id: string, more = {}) => ({_type: 'image', asset: {_type: 'reference', _ref: `asset-${id}`}, ...more})
const text = (href: string) => [{_type: 'block', _key: 'a', children: [{_type: 'span', _key: 'b', text: 'Tickets', marks: ['l']}], markDefs: [{_key: 'l', _type: 'link', href}]}]
const cases: [name: string, path: string, before: unknown, after: unknown, more?: [string, string]][] = [
  ['two documents with one title', 'venue', ref('harbour'), ref('harbour-2'), ['Harbour Café (harbour)', 'Harbour Café (harbour-2)']],
  ['two such, swapped in a list', 'partners', [ref('harbour'), ref('harbour-2')], [ref('harbour-2'), ref('harbour')]],
  ['two such, in an object', 'host', {place: ref('harbour')}, {place: ref('harbour-2')}],
  ['two such, in a list’s rows', 'acts', [{_key: 'a', _type: 'act', stage: ref('harbour'), minutes: 40}], [{_key: 'a', _type: 'act', stage: ref('harbour-2'), minutes: 40}]],
  ['a field added to a reference', 'venue', ref('harbour'), {...ref('harbour'), _weak: true}],
  ['two refused documents', 'venue', ref('secret'), ref('secret-2'), ['You do not have access (secret)', 'You do not have access (secret-2)']],
  ['two deleted documents', 'venue', ref('gone-1'), ref('gone-2')],
  ['two documents that could not be read', 'venue', ref('broken'), ref('broken-2')],
  ['two documents without a title', 'venue', ref('nameless'), ref('nameless-2')],
  ['two titles that come through another reference', 'stay', ref('stay-1'), ref('stay-2'), ['Harbour Café (stay-1)', 'Harbour Café (stay-2)']],
  ['a time’s seconds', 'starts', '2027-03-01T18:00:05Z', '2027-03-01T18:00:45Z'],
  ['two options with one title', 'mood', 'calm-01', 'calm-02', ['Calm evening (calm-01)', 'Calm evening (calm-02)']],
  ['an option’s title against the text itself', 'mood', 'calm-01', 'Calm evening'],
  ['only _type', 'host', {_type: 'host', since: '1999'}, {_type: 'band', since: '1999'}],
  ['only a hidden key, in an unknown object', 'other', {_kind: 'a'}, {_kind: 'b'}],
  ['an older image’s url', 'photo', image('1', {url: 'https://old.example/a.jpg'}), image('1', {url: 'https://old.example/b.jpg'})],
  ['another file with the same name', 'programme', {...image('1'), _type: 'file'}, {...image('2'), _type: 'file'}],
  ['another image with the same name', 'photo', image('1'), image('2')],
  ['two images without a readable name', 'photo', image('8'), image('9')],
  ['true against "On"', 'open', true, 'On'],
  ['a bare id against a reference object', 'venue', 'harbour', ref('harbour')],
  ['an item’s key', 'acts', [{_key: 'a', _type: 'act', minutes: 40}], [{_key: 'b', _type: 'act', minutes: 40}]],
  ['"(no value)" against null', 'note', '(no value)', null],
  ['"(not set)" against no field', 'note', undefined, '(not set)'],
  ['an empty list against its words', 'note', [], '(empty list)'],
  ['5 against "5"', 'seats', 5, '5'],
  ['5 against "5" in a list', 'note', [5], ['5']],
  ['a text against a list of that text', 'note', 'Jazz', ['Jazz']],
  ['a list against a list in a list', 'note', ['Jazz'], [['Jazz']]],
  ['a blank at the end', 'note', 'Jazz', 'Jazz '],
  ['a blank more inside', 'note', 'Jazz night', 'Jazz  night'],
  ['an invisible character', 'note', 'Jazz', 'Ja\u200bzz'],
  ['an accent stored in two characters', 'note', 'Caf\u00e9', 'Cafe\u0301'],
  ['a link inside rich text', 'note', text('https://a.example'), text('https://b.example')],
]
describe('two values that differ in storage never read the same', () => {
  const looks = (s: string | null) => s!.normalize('NFC').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim()
  it.each(cases)('%s', async (_, path, before, after, more) => {
    await show(before === undefined ? {} : {[path]: before}, {[path]: after})
    const pair = both(path)
    if (path === 'note' && Array.isArray(after) !== Array.isArray(before)) {
      // A bullet is a difference too.
      expect([!!change(path).querySelector('del ul'), looks(pair[0]!)]).not.toEqual([!!change(path).querySelector('ins ul'), looks(pair[1]!)])
    } else if (path === 'note' && Array.isArray(after) && Array.isArray(after[0])) {
      expect(change(path).querySelectorAll('ins ul').length).not.toBe(change(path).querySelectorAll('del ul').length)
    } else expect(looks(pair[0]!)).not.toBe(looks(pair[1]!))
    if (more) expect(pair).toEqual(more)
    expect(publish().disabled).toBe(false)
  })

  it('says nothing more where the words already differ', async () => {
    await show({partners: [ref('harbour')], starts: '2027-03-01T18:00:00Z'}, {partners: [ref('harbour'), ref('harbour-2')], starts: '2027-03-02T18:00:00Z'})
    expect([...change('partners').querySelectorAll('ins li')].map((x) => x.textContent)).toEqual(['Harbour Café', 'Harbour Café'])
    expect(both('starts').join()).not.toContain('(')
  })

  it('Publish selected’s review follows it too', async () => {
    await draw(createElement(BulkPublishReviewDialog, {reviews: [{name: 'Concert', review: review({venue: ref('harbour')}, {venue: ref('harbour-2')})}], canPublish: true, onAnswer: () => {}}))
    expect(node.querySelector('li[data-path="venue"] ins')!.textContent).toBe('Harbour Café (harbour-2)')
  })
})

describe('a title is shown only when Barkpark has allowed it for this review', () => {
  const cached = () => {
    for (const key of ['doc', 'doc-any']) qc.setQueryData([key, 'secret'], DOCS.find((d) => d._publishedId === 'secret'))
  }
  it.each([['venue', 'one type'], ['guest', 'several types'], ['gone', 'a field the schema lacks']])('%s: never the one the browser read a moment ago (%s)', async (path) => {
    cached()
    const answer = holdAnswers()
    await show({[path]: ref('secret')}, {[path]: ref('library')})
    expect(both(path)).toEqual(['Loading…', 'Loading…'])
    expect(node.textContent).not.toContain('Secret Bunker')
    await answer()
    expect(both(path)).toEqual(['You do not have access', 'Old Library'])
    expect(node.textContent).not.toContain('Secret Bunker')
  })

  it('nor through another reference', async () => {
    cached()
    await show({}, {stay: ref('stay-3')})
    expect(node.textContent).not.toContain('Secret Bunker')
  })

  it('a document read a moment ago is asked for again', async () => {
    qc.setQueryData(['doc', 'harbour'], place('harbour', 'Its old name'))
    await show({}, {venue: ref('harbour')})
    expect(result('venue')).toBe('Harbour Café')
    expect(core.asked.filter((p) => p.includes('/place/harbour?'))).toHaveLength(1)
  })
})

describe.each([['venue', 'one type'], ['guest', 'several types'], ['gone', 'a field the schema lacks']])('%s (%s): “The document does not exist” is said of a 404 alone', (path) => {
  it.each([[403, 'secret', 'You do not have access'], [500, 'broken', 'broken (Could not load the document)'], [404, 'deleted', 'The document does not exist']])('%i', async (_, id, words) => {
    await show({}, {[path]: ref(id)})
    expect(result(path)).toBe(words)
  })
})

it('Publish waits while a value still says Loading…, and a failed read does not stop it', async () => {
  const answer = holdAnswers()
  await show({}, {partners: [ref('harbour'), ref('broken')]})
  expect(result('partners')).toContain('Loading…')
  expect(publish().disabled).toBe(true)
  await act(async () => publish().click())
  expect(confirmed).not.toHaveBeenCalled()
  await answer()
  expect(result('partners')).toBe('Harbour Cafébroken (Could not load the document)')
  expect(publish().disabled).toBe(false)
  await act(async () => publish().click())
  expect(confirmed).toHaveBeenCalledTimes(1)
})

it('Publish selected waits too', async () => {
  const answer = holdAnswers()
  await draw(createElement(BulkPublishReviewDialog, {reviews: [{name: 'Concert', review: review({}, {venue: ref('harbour')})}], canPublish: true, onAnswer: () => {}}))
  const button = node.querySelector<HTMLButtonElement>('[data-testid="bulk-publish-review-confirm"]')!
  expect(button.disabled).toBe(true)
  await answer()
  expect(button.disabled).toBe(false)
})

it('a read that never answers counts as failed after ten seconds', async () => {
  vi.useFakeTimers()
  core.hold = new Promise(() => {})
  await act(async () => root.render(createElement(QueryClientProvider, {client: qc, children: createElement(LocaleProvider, {data: {locale: 'en', strings: undefined}, children: createElement(PublishReviewDialog, {title: 'Concert', prepare: async () => review({}, {venue: ref('harbour')}), refresh: async () => null, confirm: confirmed, canPublish: true, onClose: () => {}})})})))
  for (let i = 0; i < 4; i++) await act(async () => void (await vi.advanceTimersByTimeAsync(5)))
  expect(result('venue')).toBe('Loading…')
  await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)))
  expect(result('venue')).toBe('harbour (Could not load the document)')
  expect(publish().disabled).toBe(false)
})

it('a title from a draft says so', async () => {
  await show({}, {venue: ref('attic')})
  expect(result('venue')).toBe('New Attic (draft)')
  act(() => root.unmount())
  root = createRoot(node)
  await show({}, {venue: ref('attic')}, 'nb-NO')
  expect(result('venue')).toBe('New Attic (utkast)')
})

it('the footer’s tight Publish button does not reach the review’s button, which opens inside that footer', () => {
  const css = readFileSync('src/styles.css', 'utf8')
  const tight = /^([^{\n]*) \{ min-height: 25px; padding: 2px 8px 2px 2px;/m.exec(css)![1]!
  node.innerHTML = '<div class="doc-footer"><button class="publish own"></button><span class="publish-tip"><button class="publish own"></button></span><div class="menu-wrap"><button class="publish own"></button></div><div class="dialog publish-review"><footer><button class="publish" id="review"></button></footer></div></div>'
  expect([...node.querySelectorAll('.own')].map((b) => b.matches(tight))).toEqual([true, true, true])
  expect(node.querySelector('#review')!.matches(tight)).toBe(false)
})
