import type {Template} from './plugins'
import type {TranslationConfig} from './translation-group'

// A template named by a URL (a new document's `template=…,<params>`, an intent link). A URL is
// anyone's input, so only a template for the pane's own type is used; its parameters reach only
// its own function, by the names it declares and as strings; no system field (`_id`, `_type`,
// `_rev`, …) comes from a template or its parameters. Anything else gives none: the pane then
// says the document was not found, as with any id Barkpark doesn't have.

export type Resolved = {id: string; title: string; type: string; value: Record<string, unknown>; params?: Record<string, string>}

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

/**
 * B15, as the document-internationalization plugin's templates: a translated type offers one
 * way to start per language ("Post (English)"), its initial values with that language set, so
 * a new document has its language from the start. Its id is `<type>-<language>`, the plugin's.
 */
export function languageChoices(type: string, schema: {title?: string; initialValues?: Record<string, unknown>; translations?: TranslationConfig} | undefined): Resolved[] {
  const config = schema?.translations
  if (!config) return []
  const title = schema.title || type
  return config.languages.map((l) => ({id: `${type}-${l.id}`, title: `${title} (${l.title})`, type, value: {...plain(schema.initialValues), [config.languageField]: l.id}}))
}

export function resolveTemplate(templates: Template[], own: (type: string) => {title: string; value: Record<string, unknown>} | undefined, type: string, id: string, params?: Record<string, string>): Resolved | undefined {
  // The type's own way to start (its initial values): the template id is the type.
  if (id === type) {
    const o = own(type)
    return o && {id, title: o.title, type, value: plain(o.value)}
  }
  const t = templates.find((x) => x.id === id)
  if (!t || t.schemaType !== type) return undefined
  if (!t.parameters) {
    const value = templateValue(t, {})
    return value && {id, title: t.title, type, value}
  }
  const clean: Record<string, string> = {}
  for (const name of t.parameters) {
    const v = params?.[name]
    if (typeof v !== 'string') return undefined
    clean[name] = v
  }
  const value = templateValue(t, clean)
  return value && {id, title: t.title, type, value, params: clean}
}

/** A new key as Sanity makes one: 12 hex digits. */
const freshKey = (): string => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('')

/**
 * An initial value as Sanity starts it: every object in a list, at any depth, has a `_key`
 * (a fresh one when it has none; one it has is kept), so a new document or item opens on its
 * form, not on the missing-keys card (lib/broken keyProblem). Anything else is as written.
 */
export function keyedValue<T>(value: T, newKey: () => string = freshKey): T {
  const walk = (v: unknown, inList: boolean): unknown => {
    if (Array.isArray(v)) return v.map((x) => walk(x, true))
    if (!v || typeof v !== 'object' || (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null)) return v
    const out: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, false)]))
    return inList && (typeof out._key !== 'string' || !out._key) ? {...out, _key: newKey()} : out
  }
  return walk(value, false) as T
}
