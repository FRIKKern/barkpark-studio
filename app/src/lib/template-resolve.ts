import type {Template} from './plugins'
import type {TranslationConfig} from './translation-group'

// A template named by a URL (a new document's `template=…,<params>`, an intent link). A URL is
// anyone's input, so only a template for the pane's own type is used; its parameters reach only
// its own function, by the names it declares and as strings; no system field (`_id`, `_type`,
// `_rev`, …) comes from a template or its parameters. Anything else gives none: the pane then
// says the document was not found, as with any id Barkpark doesn't have.

/** `initial`: the type's own initial values that go along with `value` (a language's way to start). */
export type Resolved = {id: string; title: string; type: string; value: Record<string, unknown>; params?: Record<string, string>; initial?: Record<string, unknown>}

/**
 * B15, after the document-internationalization plugin's templates: a translated type
 * (desk.translations) starts one way per language, "Post (English)", its language field set.
 * The type's own initial values still go along (`initial`), so Barkpark fills them as usual.
 */
export function languageChoices(schema: {name: string; title?: string; initialValues?: Record<string, unknown>; translations?: TranslationConfig} | undefined): Resolved[] {
  const tr = schema?.translations
  if (!schema || !tr) return []
  const title = schema.title || schema.name
  return tr.languages.map((l) => ({id: `${schema.name}-${l.id}`, title: `${title} (${l.title})`, type: schema.name, value: {[tr.languageField]: l.id}, initial: schema.initialValues ?? {}}))
}

/** A template's value as a plain object without system fields (`_id`, `_type`, `_rev`, …); the + menu's choices go through it too. */
export const plain = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('_'))) : {}

/** A template's value for `params`, without system fields; none when its function throws (a bad config template must not take a pane down). */
export function templateValue(t: Template, params: Record<string, string>): Record<string, unknown> | undefined {
  try {
    return plain(typeof t.value === 'function' ? t.value(params) : t.value)
  } catch {
    return undefined
  }
}

export function resolveTemplate(templates: Template[], own: (type: string) => {title: string; value: Record<string, unknown>} | undefined, type: string, id: string, params?: Record<string, string>): Resolved | undefined {
  // The type's own way to start (its initial values): the template id is the type.
  if (id === type) {
    const o = own(type)
    return o && {id, title: o.title, type, value: plain(o.value)}
  }
  const t = templates.find((x) => x.id === id)
  if (!t || t.schemaType !== type) return undefined
  if (!t.parameters) return {id, title: t.title, type, value: plain(t.value)}
  const clean: Record<string, string> = {}
  for (const name of t.parameters) {
    const v = params?.[name]
    if (typeof v !== 'string') return undefined
    clean[name] = v
  }
  const value = templateValue(t, clean)
  return value && {id, title: t.title, type, value, params: clean}
}
