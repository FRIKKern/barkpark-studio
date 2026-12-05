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

/**
 * A field as the schema declares it, as far as addresses go: a `url` field is one; an object's
 * `fields` and an array's members (`of`) are walked for more. A bare name is a url field.
 */
export type UrlSchema = {name: string; type: string; fields?: readonly UrlSchema[]; of?: unknown}
type UrlSpec = readonly (string | UrlSchema)[]
/** An object type's fields (its url fields, and the objects and arrays that may hold some), by `_type`. */
export type UrlFields = (type: string) => UrlSpec
const noUrlFields: UrlFields = () => []

const asFields = (spec: UrlSpec): UrlSchema[] => spec.map((f) => (typeof f === 'string' ? {name: f, type: 'url'} : f))
/** `href` is an address on every annotation and object, whatever its schema calls it: a site draws an `href` as a link. */
const withHref = (spec: UrlSpec): UrlSchema[] => [{name: 'href', type: 'url'}, ...asFields(spec).filter((f) => f.name !== 'href')]
const membersOf = (f: UrlSchema): UrlSchema[] => (Array.isArray(f.of) ? f.of.filter(isObj) : isObj(f.of) ? [f.of] : []) as UrlSchema[]
/** A value in an address field the link input would refuse. An empty one is no address. */
const refused = (v: unknown) => v !== undefined && v !== null && v !== '' && (typeof v !== 'string' || linkHref(v) === null)

/**
 * `value` walked by its schema: every address in it (a url field, at any depth in its objects, and
 * each url in an array of them) judged as the link input judges one. A refused one is taken out
 * (the field, or the array's item); the others are cleaned. `refused`: the first refused one's path.
 * The same value when nothing changed.
 */
function judge(value: Obj, fields: readonly UrlSchema[]): {value: Obj; refused: string | null} {
  let out = value
  let first: string | null = null
  const put = (k: string, v: unknown) => {
    if (out === value) out = {...value}
    if (v === undefined) delete out[k]
    else out[k] = v
  }
  for (const f of fields) {
    const k = f.name
    const v = value[k]
    if (v === undefined) continue
    if (f.type === 'url') {
      if (refused(v)) (first ??= k), put(k, undefined)
      else if (typeof v === 'string' && v !== '' && linkHref(v) !== v) put(k, linkHref(v))
      continue
    }
    const members = membersOf(f)
    if (Array.isArray(v) && members.length) {
      const r = judgeItems(v, members)
      if (r.refused !== null) first ??= `${k}${r.refused}`
      if (r.value !== v) put(k, r.value)
      continue
    }
    if (f.fields && isObj(v)) {
      const r = judge(v, f.fields)
      if (r.refused !== null) first ??= `${k}.${r.refused}`
      if (r.value !== v) put(k, r.value)
    }
  }
  return {value: out, refused: first}
}

/**
 * An array's items judged by its members: a url, each an address; an object, by its own member
 * (by `_type`; an only member takes every item), or by every member's fields when it names none;
 * an array (an array of arrays), by the members that are arrays. `refused`: `[i]…`.
 */
function judgeItems(v: unknown[], members: readonly UrlSchema[]): {value: unknown[]; refused: string | null} {
  let changed = false
  let first: string | null = null
  const items: unknown[] = []
  for (const [i, item] of v.entries()) {
    if (Array.isArray(item)) {
      const inner = members.flatMap(membersOf)
      const r = inner.length ? judgeItems(item, inner) : {value: item, refused: null}
      if (r.refused !== null) first ??= `[${i}]${r.refused}`
      if (r.value !== item) changed = true
      items.push(r.value)
      continue
    }
    if (!isObj(item)) {
      // An item that is a value, not an object: an address when the array takes urls.
      if (!members.some((m) => m.type === 'url')) items.push(item)
      else if (refused(item)) (first ??= `[${i}]`), (changed = true)
      else if (typeof item === 'string' && item !== '' && linkHref(item) !== item) items.push(linkHref(item)), (changed = true)
      else items.push(item)
      continue
    }
    const member = members.find((m) => m.name === item._type || m.type === item._type) ?? (members.length === 1 ? members[0] : undefined)
    const fields = member ? member.fields ?? [] : members.flatMap((m) => m.fields ?? [])
    const r = judge(item, fields)
    if (r.refused !== null) first ??= `[${i}].${r.refused}`
    if (r.value !== item) changed = true
    items.push(r.value)
  }
  return {value: changed ? items : v, refused: first}
}

/**
 * The first address in `value` the link input would refuse, as its path (`href`, `cta.link.url`,
 * `links[1]`); null when none is. Addresses: `href`, and the url fields `spec` declares, at any depth.
 */
export function refusedUrl(value: Obj, spec: UrlSpec = []): string | null {
  return judge(value, withHref(spec)).refused
}

/**
 * A rich text annotation's or object's fields (the dialog's, a pasted link's) with every address
 * (`href`, and the url fields `spec` declares, at any depth) judged as the link input's: cleaned,
 * or null when one may not be linked.
 */
export function annotationHref<T extends Obj>(value: T, spec: UrlSpec = []): T | null {
  const r = judge(value, withHref(spec))
  return r.refused === null ? (r.value as T) : null
}

/**
 * Portable Text blocks (an HTML paste, a drop, a plugin's insert) with every address the link
 * input would refuse taken out: an annotation with one comes off (its markDef, and its mark on the
 * words, which stay); an inline or block object keeps itself and loses only that field (or that
 * item of an array of urls), at any depth. Addresses are `href` and the url fields `urlFields`
 * declares for the type. Blocks inside other values (a table's cells) too. The same array when
 * nothing changed.
 */
export function safeLinks<T>(blocks: T[], urlFields: UrlFields = noUrlFields): T[] {
  const spec = (d: Obj) => (typeof d._type === 'string' ? urlFields(d._type) : [])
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
    if (!inDefs && typeof node._type === 'string' && node._type !== 'block' && node._type !== 'span') node = judge(node, withHref(spec(node))).value
    if (!Array.isArray(node.markDefs)) return node
    const defs = node.markDefs as unknown[]
    const bad = new Set(defs.filter((d): d is Obj => isObj(d) && annotationHref(d, spec(d)) === null).map((d) => d._key))
    const cleaned = defs.map((d) => (isObj(d) && !bad.has(d._key) ? annotationHref(d, spec(d)) ?? d : d))
    if (!bad.size && cleaned.every((d, i) => d === defs[i])) return node
    const unmark = (c: unknown): unknown => (isObj(c) && Array.isArray(c.marks) && c.marks.some((m) => bad.has(m)) ? {...c, marks: c.marks.filter((m) => !bad.has(m))} : c)
    return {...node, markDefs: cleaned.filter((d) => !(isObj(d) && bad.has(d._key))), ...(Array.isArray(node.children) && {children: node.children.map(unmark)})}
  }
  return walk(blocks) as T[]
}
