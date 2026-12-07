// The colour field's value as Sanity and Barkpark store it: a '#rrggbb' string from
// Barkpark, or Sanity's color-input object {hex, alpha, hsl, …} from an import.
// Pure, so the input's parsing is unit-tested here.

/** Typed or pasted text as '#rrggbb' (lowercase; '#fff' and a missing '#' allowed), else null. */
export function normaliseHex(text: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim())
  if (!m) return null
  const h = m[1]!.toLowerCase()
  return '#' + (h.length === 3 ? [...h].map((c) => c + c).join('') : h)
}

/** A stored value's colour as '#rrggbb': a hex string or an object's `hex`; undefined when it has none. */
export function readHex(value: unknown): string | undefined {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? (value as {hex?: unknown}).hex : value
  return typeof raw === 'string' ? (normaliseHex(raw) ?? undefined) : undefined
}

/** options.colorList (hex strings or {hex}) as distinct '#rrggbb' swatches; unreadable entries dropped. */
export function swatchesOf(colorList: unknown): string[] {
  if (!Array.isArray(colorList)) return []
  return [...new Set(colorList.map(readHex).filter((h): h is string => !!h))]
}
