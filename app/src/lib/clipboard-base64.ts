// The clipboard item's base64 (Sanity's `data-sanity-clipboard-base64`), as UTF-8.
// Encoded in slices: one String.fromCharCode(...bytes) over a large document throws
// RangeError (too many arguments), which left Copy document doing nothing.
const CHUNK = 0x8000

export function toBase64(s: string): string {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  return btoa(bin)
}

export const fromBase64 = (b: string) => new TextDecoder().decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)))
