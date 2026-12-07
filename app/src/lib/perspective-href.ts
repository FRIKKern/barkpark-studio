// The perspective in a pane href, kept apart from the router so unit tests can read it.

/**
 * The perspective travels with navigation, as Sanity's does: an href without one
 * keeps the page's ?perspective=published; `perspective=drafts` is how a link asks
 * for drafts (the default, so it leaves the URL). Inline changes (J68) travel too.
 */
export function withPerspective(href: string, published: boolean, inline = false): string {
  const [path, query = ''] = href.split(/\?(.*)/s)
  const q = new URLSearchParams(query)
  if (q.get('perspective') === 'drafts') q.delete('perspective')
  else if (published && !q.has('perspective')) q.set('perspective', 'published')
  if (inline && !q.has('displayInlineChanges')) q.set('displayInlineChanges', 'true')
  const qs = q.toString()
  return qs ? `${path}?${qs}` : path!
}

/**
 * A new document opens in Drafts, as Sanity's always does: under ?perspective=published
 * its pane would show the (missing) published version, an empty read-only stub. The
 * href asks for drafts, so withPerspective drops the page's published perspective.
 */
export function newDocHref(href: string): string {
  const [path, query = ''] = href.split(/\?(.*)/s)
  const q = new URLSearchParams(query)
  q.set('perspective', 'drafts')
  return `${path}?${q}`
}
