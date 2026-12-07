// A row that is a real link and also opens in place (a global search result, as
// Sanity's intent links): a plain press opens it here; a modifier press or the middle
// button is the browser's (a new tab or window), and any other button (the context
// menu's) does nothing of ours.
export type LinkPress = 'here' | 'browser' | 'none'

type Press = {button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean}

/** What a mouse press on a link row asks for. */
export function linkPress(e: Press): LinkPress {
  if (e.button === 1) return 'browser'
  if (e.button !== 0) return 'none'
  return e.metaKey || e.ctrlKey || e.shiftKey || e.altKey ? 'browser' : 'here'
}

/** A document's place in Structure: its type's list and the document, unscoped. */
export const structureHref = (d: {_type: string; _publishedId: string}) => `/structure/${d._type};${encodeURIComponent(d._publishedId)}`
