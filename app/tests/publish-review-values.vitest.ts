// @vitest-environment happy-dom
import {act, createElement} from 'react'
import {createRoot} from 'react-dom/client'
import {readFileSync} from 'node:fs'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {NB as nb} from '../src/i18n/nb'
import {LocaleProvider} from '../src/lib/i18n'
import type {PublishReview} from '../src/lib/publish-review'

// Publish's review in an editor's words: never a stored reference, option value or yes/no as code.
const field = (name: string, title: string, type: string, more = {}) => ({name, title, type, ...more})
const venue = field('venue', 'Venue', 'reference', {refType: 'place'})
const schemas = [
  {name: 'place', title: 'Place', fields: [field('title', 'Name', 'string')]},
  {name: 'event', title: 'Event', fields: [
    venue,
    field('partners', 'Partners', 'arrayOf', {of: {name: '', type: 'reference', refType: 'place'}}),
    field('host', 'Host', 'composite', {fields: [field('place', 'Host place', 'reference', {refType: 'place'}), field('since', 'Since', 'string')]}),
    field('acts', 'Acts', 'arrayOf', {of: {name: 'act', type: 'composite', fields: [field('stage', 'Stage', 'reference', {refType: 'place'}), field('minutes', 'Minutes', 'number')]}}),
    field('mood', 'Mood', 'select', {options: [{value: 'calm-01', title: 'Calm evening'}]}),
    field('open', 'Open to all', 'boolean'),
    field('photo', 'Photo', 'image'),
  ]},
]
const place = (id: string, title?: string) => ({_id: id, _publishedId: id, _type: 'place', ...(title && {title})})
const docs: Record<string, unknown> = {harbour: place('harbour', 'Harbour Café'), library: place('library', 'Old Library'), nameless: place('nameless'), secret: place('secret', 'Secret Bunker'), broken: place('broken', 'Broken Barn')}
const status: Record<string, number> = {secret: 403, broken: 500}

vi.mock('../src/server/barkpark', () => ({workspaceLocale: vi.fn()}))
vi.mock('../src/lib/edits', () => ({reasonOf: () => undefined}))
vi.mock('../src/components/FileInput', () => ({useFileInfo: () => ({data: {name: 'poster.jpg'}})}))
vi.mock('../src/lib/data', async (actual) => {
  const read = (id: string) => async () => {
    if (status[id]) throw new Error(`Barkpark /v1/data/doc/x → ${status[id]}`)
    return docs[id] ?? null
  }
  return {
    ...(await actual<typeof import('../src/lib/data')>()),
    schemasQuery: {queryKey: ['schemas'], queryFn: async () => schemas},
    docQuery: (_: unknown, id: string) => ({queryKey: ['doc', id], queryFn: read(id)}),
    anyDocQuery: (id: string) => ({queryKey: ['doc-any', id], queryFn: read(id)}),
  }
})
const {PublishReviewDialog, BulkPublishReviewDialog} = await import('../src/components/PublishReviewDialog')

const ref = (id: string) => ({_type: 'reference', _ref: id})
const review = (before: Record<string, unknown>, after: Record<string, unknown>): PublishReview => ({
  id: 'e1', type: 'event', draftRevision: 'd', draftHash: 'h', publishedRevision: 'p', diffDigest: 'x', review: 'signed',
  before: {title: 'Concert', content: before}, result: {title: 'Concert', content: after},
})
let node: HTMLDivElement
let root: ReturnType<typeof createRoot>
let qc: QueryClient
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
})
afterEach(() => {
  act(() => root.unmount())
  node.remove()
  vi.unstubAllGlobals()
})
async function draw(el: ReturnType<typeof createElement>, locale: 'en' | 'nb-NO' = 'en') {
  await act(async () => root.render(createElement(QueryClientProvider, {client: qc, children: createElement(LocaleProvider, {data: {locale, strings: locale === 'en' ? undefined : nb}, children: el})})))
  for (let i = 0; i < 4; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 5))))
}
const show = (before: Record<string, unknown>, after: Record<string, unknown>, locale?: 'en' | 'nb-NO') =>
  draw(createElement(PublishReviewDialog, {title: 'Concert', prepare: async () => review(before, after), refresh: async () => null, confirm: async () => {}, canPublish: true, onClose: () => {}}), locale)
const change = (path: string) => node.querySelector(`.publish-review-changes li[data-path="${path}"]`)!
const result = (path: string) => node.querySelector(`.publish-review-result [data-path="${path}"] dd`)!.textContent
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
  expect([...node.querySelectorAll('.publish-review-result [data-path="partners"] li')].map((x) => x.textContent)).toEqual(['Uten tittel', 'Dokumentet finnes ikke', 'Du har ikke tilgang', 'Kunne ikke laste dokumentet'])
})

it('a refused read never shows a title read earlier', async () => {
  qc.setQueryData(['doc', 'secret'], docs.secret, {updatedAt: 1})
  await show({venue: ref('secret')}, {venue: ref('harbour')})
  expect(change('venue').querySelector('del')!.textContent).toBe('You do not have access')
  expect(node.textContent).not.toContain('Secret Bunker')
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

it('the footer’s tight Publish button does not reach the review’s button, which opens inside that footer', () => {
  const css = readFileSync('src/styles.css', 'utf8')
  const tight = /^([^{\n]*) \{ min-height: 25px; padding: 2px 8px 2px 2px;/m.exec(css)![1]!
  node.innerHTML = '<div class="doc-footer"><button class="publish own"></button><span class="publish-tip"><button class="publish own"></button></span><div class="menu-wrap"><button class="publish own"></button></div><div class="dialog publish-review"><footer><button class="publish" id="review"></button></footer></div></div>'
  expect([...node.querySelectorAll('.own')].map((b) => b.matches(tight))).toEqual([true, true, true])
  expect(node.querySelector('#review')!.matches(tight)).toBe(false)
})
