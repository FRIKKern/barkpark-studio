// Whose edits a page holds (task-03ca6c0c9a79adf1): the editor signed in when they were
// typed. A lost session keeps them for that editor (J48); anyone else signing in on the
// page neither sees nor sends them. No imports at run time, so the rule has a fast test
// (lib/edits.ts uses it).
import type {QueryClient} from '@tanstack/react-query'

/** Told each sign-in's email (null: signed out); answers whether the held edits stay. */
export function heldFor(): (email: string | null) => boolean {
  let owner: string | null = null
  return (email) => {
    if (!email) return true // signed out: held for whoever signs in next, if that is them
    const theirs = !owner || owner === email
    owner = email
    return theirs
  }
}

/** Where the Media tool holds asset details typed and not saved (components/MediaLibrary.tsx), by asset: for their editor, by the rule above. */
export const MEDIA_TYPED = ['media-typed']
/** Drop them: one asset's (it was deleted), or all of them (someone else signed in: editorIs said no). */
export function dropMediaTyped(qc: QueryClient, asset?: string) {
  if (asset === undefined) qc.removeQueries({queryKey: MEDIA_TYPED})
  else qc.setQueryData<Record<string, unknown>>(MEDIA_TYPED, (held) => held && Object.fromEntries(Object.entries(held).filter(([id]) => id !== asset)))
}
