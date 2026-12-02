/**
 * The JSX opening tag (`<button …>`) that holds `needle`, read from a component's source:
 * from the last `<tag` before it to the first `>` outside any `{…}` (an arrow in a handler
 * is not the end). Undefined when the needle is not inside such a tag. For source checks
 * in unit tests (J57's tooltips), not for the running app.
 */
export function openingTag(source: string, needle: string, tag = 'button'): string | undefined {
  const at = source.indexOf(needle)
  if (at < 0) return undefined
  const start = source.lastIndexOf(`<${tag}`, at)
  if (start < 0) return undefined
  let depth = 0
  for (let i = start; i < source.length; i++) {
    const c = source[i]
    if (c === '{') depth++
    else if (c === '}') depth--
    else if (c === '>' && depth === 0) return i >= at ? source.slice(start, i + 1) : undefined
  }
  return undefined
}
