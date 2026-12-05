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
 * A rich text annotation's fields (the dialog's, a pasted link's) with its `href` judged as the
 * link input's: cleaned, or null when it may not be linked. No href (or an empty one) is no link to judge.
 */
export function annotationHref<T extends Obj>(value: T): T | null {
  if (value.href === undefined || value.href === null || value.href === '') return value
  if (typeof value.href !== 'string') return null
  const href = linkHref(value.href)
  return href === null ? null : href === value.href ? value : {...value, href}
}

/**
 * Portable Text blocks (an HTML paste, a drop) with every annotation whose href may not be linked
 * taken off: its markDef, and its mark on the words, which stay. Blocks inside other values (a
 * table's cells) too. The same array when nothing changed.
 */
export function safeLinks<T>(blocks: T[]): T[] {
  let changed = false
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) {
      const out = v.map(walk)
      return out.some((x, i) => x !== v[i]) ? out : v
    }
    if (!isObj(v)) return v
    const fixed: Obj = {}
    let any = false
    for (const [k, x] of Object.entries(v)) {
      const w = walk(x)
      fixed[k] = w
      if (w !== x) any = true
    }
    const node = any ? fixed : v
    if (!Array.isArray(node.markDefs)) return node
    const bad = new Set(node.markDefs.filter((d): d is Obj => isObj(d) && annotationHref(d) === null).map((d) => d._key))
    const cleaned = node.markDefs.map((d) => (isObj(d) && !bad.has(d._key) ? annotationHref(d) ?? d : d))
    if (!bad.size && cleaned.every((d, i) => d === (node.markDefs as unknown[])[i])) return node
    changed = true
    const unmark = (c: unknown): unknown => (isObj(c) && Array.isArray(c.marks) && c.marks.some((m) => bad.has(m)) ? {...c, marks: c.marks.filter((m) => !bad.has(m))} : c)
    return {...node, markDefs: cleaned.filter((d) => !(isObj(d) && bad.has(d._key))), ...(Array.isArray(node.children) && {children: node.children.map(unmark)})}
  }
  const out = walk(blocks) as T[]
  return changed || out !== blocks ? out : blocks
}
