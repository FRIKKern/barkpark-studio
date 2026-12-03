// A colour field's value as Sanity's color input reads it: a hex string here,
// or @sanity/color-input's {hex, alpha, hsl, rgb} object from an import. Both
// read as one '#rrggbb'; typed or pasted text is normalised the same way.

const SHORT = /^[0-9a-f]{3}$/i
const LONG = /^[0-9a-f]{6}$/i

/** '#rrggbb' (lower case) from typed text: '#FFF', 'ff6347', ' #FF6347 '; null when it isn't a hex colour. */
export function normaliseHex(text: string): string | null {
  const bare = text.trim().replace(/^#/, '')
  if (SHORT.test(bare)) return `#${[...bare].map((c) => c + c).join('')}`.toLowerCase()
  if (LONG.test(bare)) return `#${bare}`.toLowerCase()
  return null
}

/** A stored value's colour: a hex string in any of normaliseHex's forms, or an object's `hex`; null otherwise. */
export function readHex(value: unknown): string | null {
  if (typeof value === 'string') return normaliseHex(value)
  if (isColorObject(value)) return normaliseHex(value.hex)
  return null
}

/** Sanity's color-input value ({hex, alpha, …}): kept as it is, never overwritten with a string. */
export function isColorObject(value: unknown): value is {hex: string} {
  return !!value && typeof value === 'object' && !Array.isArray(value) && typeof (value as {hex?: unknown}).hex === 'string'
}

/** The preset swatches of options.colorList (hex strings or {hex}), normalised, unreadable ones and repeats dropped. */
export function colorList(options: unknown): string[] {
  const list = options && typeof options === 'object' ? (options as {colorList?: unknown}).colorList : undefined
  if (!Array.isArray(list)) return []
  return [...new Set(list.map(readHex).filter((h): h is string => !!h))]
}
