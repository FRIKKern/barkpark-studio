// J59: the locations banner's words, tone and links, kept apart from lib/locations.ts
// (it imports a server function) so they can be tested on their own.

import type {Location} from './locations'

/** Sanity's banner tones. */
export type LocationsTone = 'positive' | 'caution' | 'critical'

/** Sanity's resolver answer: the pages, and optionally the banner's own message and tone. */
export type LocationsState = {locations?: Location[]; message?: string; tone?: LocationsTone}

/** What `presentation.locations` may return: the pages, Sanity's object, or nothing (no banner). */
export type LocationsResult = Location[] | LocationsState | null | undefined

const tones: readonly string[] = ['positive', 'caution', 'critical']

/** The resolver's answer as one shape; undefined when the type has no banner. */
export function readLocations(result: LocationsResult): {locations: Location[]; message?: string; tone?: LocationsTone} | undefined {
  if (result == null) return undefined
  if (Array.isArray(result)) return {locations: result}
  const message = typeof result.message === 'string' && result.message.trim() ? result.message : undefined
  const tone = typeof result.tone === 'string' && tones.includes(result.tone) ? result.tone : undefined
  return {locations: Array.isArray(result.locations) ? result.locations : [], ...(message ? {message} : {}), ...(tone ? {tone} : {})}
}

/** The toggle's words: "Resolving…" while asked, then the resolver's message, else the count. */
export function locationsLabel(t: (en: string, vars?: Record<string, string | number>) => string, state: {pending: boolean; count: number; message?: string}): string {
  if (state.pending) return t('Resolving locations...')
  if (state.message) return state.message
  if (state.count === 0) return t('Not used on any pages')
  return state.count === 1 ? t('Used on one page') : t('Used on {count} pages', {count: state.count})
}

/**
 * A location's Presentation search: the page and this document's panel, keeping the
 * perspective and viewport the editor is in (a location opened from Published stays Published).
 */
export function locationSearch(href: string, pane: string, current: {perspective?: unknown; viewport?: unknown}) {
  return {
    preview: href.startsWith('/') ? href : undefined,
    pane,
    ...(current.perspective === 'published' ? {perspective: 'published'} : {}),
    ...(current.viewport === 'mobile' ? {viewport: 'mobile' as const} : {}),
  }
}
