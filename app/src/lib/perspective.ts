import {useRouterState} from '@tanstack/react-router'

export {newDocHref, withPerspective} from './perspective-href.ts'

/** Sanity's perspective, from the URL: 'published' shows published versions read-only. */
export const usePublishedPerspective = () =>
  useRouterState({select: (s) => (s.location.search as {perspective?: string}).perspective === 'published'})

/**
 * J68: Sanity's "Inline changes" (?displayInlineChanges=true): a changed text field shows
 * what changed since publish. Sticky like the perspective (the router reads `true` as a boolean).
 */
export const useInlineChanges = () => useRouterState({select: (s) => String((s.location.search as {displayInlineChanges?: unknown}).displayInlineChanges) === 'true'})
