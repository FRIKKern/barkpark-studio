// A document row's preview: the schema's list_preview, else the one Sanity guesses from
// its fields (a title, name, label, heading, header or caption string, else the first
// string field; the first image field as media), as array items already do.
import type {Doc, ListPreview, Schema} from './data.ts'
import type {T} from './i18n.ts'
import {guessedPreview} from './array-members.ts'
import {titleText} from './preview.ts'

/** The list_preview a type's rows read: its own when it says anything, else the guessed one. */
export function docListPreview(schema: Pick<Schema, 'fields' | 'listPreview'> | undefined): ListPreview | undefined {
  if (!schema) return undefined
  const own = schema.listPreview
  if (own && Object.keys(own).length) return own
  const {title, media} = guessedPreview(schema)
  return {...(typeof title === 'string' ? {title} : {}), ...(media ? {media} : {})}
}

/**
 * Preview title per Sanity's rules: list_preview.title, a path ("slug.current", J56),
 * else the guessed title field, else title/name. `deref`: the documents a path through a
 * reference reads ("author.name"; cachedDoc, components/Preview.tsx useTitleRefs). Without
 * one, the placeholder: 'Untitled', or with `t` in the editor's language (anything shown or
 * announced passes it; sorting and matching don't).
 */
export function previewTitle(doc: Doc | null | undefined, schema?: Pick<Schema, 'fields' | 'listPreview'>, t?: T, deref?: (id: string) => unknown): string {
  return titleText(doc, docListPreview(schema)?.title, deref) ?? (t ? t('Untitled') : 'Untitled')
}
