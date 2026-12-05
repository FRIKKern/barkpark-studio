import {declaredAnnotations, declaredDecorators, list, type Named} from './pt-value.ts'

// The canvas toolbar's tools (BodyToolbar), from the field's `blocks`: each entry a bare
// name or Sanity's {title, value}, read as the rich text input reads them (pt-value.ts),
// so a declared title stays the tool's label. Only what the canvas can run is kept.

const STYLES = ['normal', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote']
// The toolbar's mark names: Portable Text's strike-through is its strikethrough.
const MARKS = ['strong', 'em', 'code', 'underline', 'strikethrough']
const MARK_ALIAS: Record<string, string> = {'strike-through': 'strikethrough'}
const LISTS = ['bullet', 'number']

export type ToolbarVocabulary = {styles: Named[]; marks: Named[]; lists: Named[]; link: boolean}

const known = (names: string[]) => (n: Named) => names.includes(n.name)

export function toolbarVocabulary(blocks: unknown): ToolbarVocabulary {
  const b = blocks && typeof blocks === 'object' && !Array.isArray(blocks) ? (blocks as Record<string, unknown>) : {}
  return {
    styles: list(b.styles, STYLES).filter(known(STYLES)),
    marks: list(declaredDecorators(b), MARKS, MARK_ALIAS).filter(known(MARKS)),
    lists: list(b.lists, LISTS).filter(known(LISTS)),
    link: list(declaredAnnotations(b), ['link']).some((a) => a.name === 'link'),
  }
}

/** The declared title of `name` in `entries`, if it has one. */
export const titleOf = (entries: Named[], name: string): string | undefined => entries.find((n) => n.name === name)?.title
