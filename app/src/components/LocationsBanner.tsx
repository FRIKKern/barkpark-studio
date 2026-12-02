import {useContext, useEffect, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {Link, useRouterState} from '@tanstack/react-router'
import type {Doc} from '../lib/data'
import {useT} from '../lib/i18n'
import {locationsQuery, type Location} from '../lib/locations'
import {locationSearch, locationsLabel, readLocations} from '../lib/location-banner'
import studio from '../studio.config'
import {ChevronRight, Desktop, InfoOutline} from './icons'
import {InPresentationContext} from './PaneLink'

/**
 * Sanity's areUrlsMatching: a location is the page shown when the paths agree and the
 * page's URL carries every search parameter the location's has.
 */
export function isShownLocation(shown: string, href: string): boolean {
  const page = new URL(shown, 'http://x')
  const at = new URL(href, page)
  if (page.origin !== at.origin || page.pathname !== at.pathname) return false
  for (const [k, v] of at.searchParams) if (page.searchParams.get(k) !== v) return false
  return true
}

/**
 * J62, Sanity's locations banner: "Used on N pages" over the form, unfolding to
 * the pages; each opens Presentation there with this document in its panel.
 * Shown for a type the studio config gives pages of its own (as Sanity's resolver
 * decides which types have a banner); Barkpark adds the referrers' pages.
 */
export function LocationsBanner({doc}: {doc: Doc}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const config = studio.presentation
  // In Presentation, the page the preview shows is marked (Sanity's pressed card).
  const inPresentation = useContext(InPresentationContext)
  const shown = useRouterState({select: (st) => (st.location.search as {preview?: unknown}).preview})
  // A location keeps the editor's perspective and viewport (opened from Published, it stays Published).
  const perspective = useRouterState({select: (st) => (st.location.search as {perspective?: unknown}).perspective})
  const viewport = useRouterState({select: (st) => (st.location.search as {viewport?: unknown}).viewport})
  // J59: the config answers with the pages, or Sanity's {locations, message, tone}.
  const own = readLocations(config?.locations?.(doc))
  // Asked a moment after the pane opens: the document's own read goes first (F2).
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setAsked(true), 250)
    return () => clearTimeout(timer)
  }, [])
  const {data: referrers, isPending} = useQuery({...locationsQuery(doc._publishedId), enabled: asked && own !== undefined})
  if (!config || own === undefined) return null
  const origin = new URL(config.previewUrl).origin
  // A referrer's URL on our site reads as its path, as the config's own do.
  const all: Location[] = [...own.locations, ...(referrers ?? []).map((l) => ({...l, href: l.href.startsWith(origin) ? l.href.slice(origin.length) || '/' : l.href}))]
  const locations = all.filter((l, i) => all.findIndex((x) => x.href === l.href) === i)
  const label = locationsLabel(t, {pending: isPending, count: locations.length, message: own.message})
  return (
    <section className="locations-banner" data-open={open || undefined} data-tone={(!isPending && own.tone) || undefined}>
      <button type="button" className="locations-toggle" aria-expanded={open} disabled={!locations.length} onClick={() => setOpen((o) => !o)}>
        {/* Sanity's: a chevron when there are pages to unfold, an info icon when there are none. */}
        <span className="locations-chevron" data-open={open || undefined}>
          {!isPending && !locations.length ? <InfoOutline /> : <ChevronRight />}
        </span>
        {label}
      </button>
      {open && (
        <ul>
          {locations.map((l) => (
            <li key={l.href}>
              <Link to="/presentation" search={locationSearch(l.href, `${doc._type};${doc._publishedId}`, {perspective, viewport})} className="location" data-shown={(inPresentation && typeof shown === 'string' && isShownLocation(shown, l.href)) || undefined}>
                <Desktop />
                <span>
                  <span>{l.title}</span>
                  <small>{l.href}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
