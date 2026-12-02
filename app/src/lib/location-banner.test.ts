// J59: the locations banner takes Sanity's {locations, message, tone} as well as a plain list,
// and a location opened from Published lands in Presentation still Published.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {locationSearch, locationsLabel, readLocations, type LocationsResult} from './location-banner.ts'

const t = (en: string, vars?: Record<string, string | number>) => en.replace('{count}', String(vars?.count ?? ''))
const page = {title: 'Post', href: '/posts/a'}

test('the array form is the pages, with no message or tone; undefined or null is no banner', () => {
  assert.deepEqual(readLocations([page]), {locations: [page]})
  assert.deepEqual(readLocations([]), {locations: []})
  assert.equal(readLocations(undefined), undefined)
  assert.equal(readLocations(null), undefined)
})

test('the object form carries its message and tone; an unknown tone or a blank message is dropped', () => {
  assert.deepEqual(readLocations({locations: [], message: 'Add a slug', tone: 'caution'}), {locations: [], message: 'Add a slug', tone: 'caution'})
  assert.deepEqual(readLocations({locations: [page], tone: 'positive'}), {locations: [page], tone: 'positive'})
  assert.deepEqual(readLocations({message: 'Broken', tone: 'critical'}), {locations: [], message: 'Broken', tone: 'critical'})
  assert.deepEqual(readLocations({locations: [page], message: '  ', tone: 'loud'} as unknown as LocationsResult), {locations: [page]})
})

test('the label: resolving first, then the message, else the page count', () => {
  assert.equal(locationsLabel(t, {pending: true, count: 0, message: 'Add a slug'}), 'Resolving locations...')
  assert.equal(locationsLabel(t, {pending: false, count: 0, message: 'Add a slug'}), 'Add a slug')
  assert.equal(locationsLabel(t, {pending: false, count: 2, message: 'Shown twice'}), 'Shown twice')
  assert.equal(locationsLabel(t, {pending: false, count: 0}), 'Not used on any pages')
  assert.equal(locationsLabel(t, {pending: false, count: 1}), 'Used on one page')
  assert.equal(locationsLabel(t, {pending: false, count: 3}), 'Used on 3 pages')
})

test('a location link keeps the perspective and the viewport', () => {
  assert.deepEqual(locationSearch('/posts/a', 'post;p1', {perspective: 'published', viewport: 'mobile'}), {preview: '/posts/a', pane: 'post;p1', perspective: 'published', viewport: 'mobile'})
  assert.deepEqual(locationSearch('/posts/a', 'post;p1', {}), {preview: '/posts/a', pane: 'post;p1'})
  // Only Published and mobile travel: drafts is the default, and other values are not Presentation's.
  assert.deepEqual(locationSearch('/', 'post;p1', {perspective: 'drafts', viewport: 'desktop'}), {preview: '/', pane: 'post;p1'})
  // A page off the site is not a preview path.
  assert.deepEqual(locationSearch('https://other.example/x', 'post;p1', {perspective: 'published'}), {preview: undefined, pane: 'post;p1', perspective: 'published'})
})
