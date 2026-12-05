// J10: the addresses a link in the rich text field may carry: Barkpark's reader allowlist
// (the canvas's safe-url.js; Barkpark refuses the rest too): http, https, mailto, tel, a
// relative or in-document address, "#". A javascript:, data: or protocol-relative address
// is refused before it reaches the canvas.
const ALLOWED_SCHEME = /^(?:https?|mailto|tel):/i
const IN_DOC = /^(#|\?|\.\/|\.\.\/)/
const CONTROLS = /[\u0000-\u001f\u007f-\u009f]/g

/** The address to link, cleaned, or null when it may not be linked. */
export function linkHref(raw: string): string | null {
  const href = raw.replace(CONTROLS, '').trim()
  if (!href) return null
  if (href.startsWith('/')) return /^\/[/\\]/.test(href) ? null : href
  return ALLOWED_SCHEME.test(href) || IN_DOC.test(href) ? href : null
}

/**
 * A stored link's address as the read view and Review changes may draw it: the allowlist
 * above, or undefined, and the link is drawn as its words (a javascript: or data: address
 * written by the API, an import or another client; task-b0b5853a3fb71864), as the canvas does.
 */
export const storedHref = (href: string | null | undefined) => (href ? (linkHref(href) ?? undefined) : undefined)

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** The names of an object type's address fields (its schema's `url` fields), by `_type`; `href` is always one. */
export type UrlFields = (type: string) => readonly string[]
const noUrlFields: UrlFields = () => []
const addressNames = (names: readonly string[]) => ['href', ...names.filter((n) => n !== 'href')]

/** The first address field of `value` (`href`, and `names`: its url fields) the link input would refuse; null when none is. */
export function refusedUrl(value: Obj, names: readonly string[] = []): string | null {
  for (const k of addressNames(names)) {
    const v = value[k]
    if (v === undefined || v === null || v === '') continue
    if (typeof v !== 'string' || linkHref(v) === null) return k
  }
  return null
}

/**
 * A rich text annotation's or object's fields (the dialog's, a pasted link's) with its addresses
 * (`href`, and `names`: the type's url fields) judged as the link input's: cleaned, or null when
 * one may not be linked. An empty address is no address to judge.
 */
export function annotationHref<T extends Obj>(value: T, names: readonly string[] = []): T | null {
  if (refusedUrl(value, names) !== null) return null
  let out = value
  for (const k of addressNames(names)) {
    const v = value[k]
    if (typeof v !== 'string' || v === '') continue
    const href = linkHref(v)!
    if (href !== v) out = {...out, [k]: href}
  }
  return out
}

/**
 * Portable Text blocks (an HTML paste, a drop, a plugin's insert) with every address the link
 * input would refuse taken out: an annotation with one comes off (its markDef, and its mark on the
 * words, which stay); an inline or block object keeps itself and loses that field. Addresses are
 * `href` and the url fields `urlFields` names for the type. Blocks inside other values (a table's
 * cells) too. The same array when nothing changed.
 */
export function safeLinks<T>(blocks: T[], urlFields: UrlFields = noUrlFields): T[] {
  const names = (d: Obj) => (typeof d._type === 'string' ? urlFields(d._type) : [])
  const walk = (v: unknown, inDefs = false): unknown => {
    if (Array.isArray(v)) {
      const out = v.map((x) => walk(x, inDefs))
      return out.some((x, i) => x !== v[i]) ? out : v
    }
    if (!isObj(v)) return v
    const fixed: Obj = {}
    let any = false
    for (const [k, x] of Object.entries(v)) {
      const w = walk(x, k === 'markDefs')
      fixed[k] = w
      if (w !== x) any = true
    }
    let node = any ? fixed : v
    // An object (not a text block or span, not a markDef: its block judges it): a refused address goes, the object stays.
    if (!inDefs && typeof node._type === 'string' && node._type !== 'block' && node._type !== 'span') {
      const own = names(node)
      const bad = addressNames(own).filter((k) => refusedUrl({[k]: node[k]}, [k]) !== null)
      if (bad.length) node = Object.fromEntries(Object.entries(node).filter(([k]) => !bad.includes(k)))
      node = annotationHref(node, own) ?? node
    }
    if (!Array.isArray(node.markDefs)) return node
    const defs = node.markDefs as unknown[]
    const bad = new Set(defs.filter((d): d is Obj => isObj(d) && annotationHref(d, names(d)) === null).map((d) => d._key))
    const cleaned = defs.map((d) => (isObj(d) && !bad.has(d._key) ? annotationHref(d, names(d)) ?? d : d))
    if (!bad.size && cleaned.every((d, i) => d === defs[i])) return node
    const unmark = (c: unknown): unknown => (isObj(c) && Array.isArray(c.marks) && c.marks.some((m) => bad.has(m)) ? {...c, marks: c.marks.filter((m) => !bad.has(m))} : c)
    return {...node, markDefs: cleaned.filter((d) => !(isObj(d) && bad.has(d._key))), ...(Array.isArray(node.children) && {children: node.children.map(unmark)})}
  }
  return walk(blocks) as T[]
}
