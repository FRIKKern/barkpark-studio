// J57: reads a component's source for its <button> tags, so a test can say which icon buttons
// carry data-tip (components/Tip.tsx IconTips shows it on hover and keyboard focus).

/** One opening <button ...> tag: its attributes by name, each value as written (`{...}` or `"..."`). */
export type ButtonTag = {attrs: Map<string, string>}

/** The end of a `{...}` value starting at `at` (the brace), skipping strings, comments and nested braces. */
function braceEnd(src: string, at: number): number {
  let depth = 0
  for (let i = at; i < src.length; i++) {
    const c = src[i]
    if (src.startsWith('//', i) || src.startsWith('/*', i)) {
      const end = src[i + 1] === '/' ? src.indexOf('\n', i) : src.indexOf('*/', i) + 1
      if (end <= 0) return -1
      i = end
    } else if (c === "'" || c === '"' || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++
    } else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i
  }
  return -1
}

/** Every opening <button> tag in a JSX source, attributes parsed (arrow functions in values included). */
export function buttonTags(src: string): ButtonTag[] {
  const tags: ButtonTag[] = []
  const open = /<button(?=[\s>])/g
  for (let m = open.exec(src); m; m = open.exec(src)) {
    const attrs = new Map<string, string>()
    let i = m.index + m[0].length
    while (i < src.length) {
      while (/\s/.test(src[i])) i++
      if (src[i] === '>' || src.startsWith('/>', i)) break
      const name = /^[\w-]+/.exec(src.slice(i))?.[0]
      if (!name) {
        // A spread ({...props}): skip it.
        if (src[i] !== '{') break
        const end = braceEnd(src, i)
        if (end < 0) break
        i = end + 1
        continue
      }
      i += name.length
      let value = ''
      if (src[i] === '=') {
        i++
        if (src[i] === '{') {
          const end = braceEnd(src, i)
          if (end < 0) break
          value = src.slice(i, end + 1)
          i = end + 1
        } else if (src[i] === '"' || src[i] === "'") {
          const end = src.indexOf(src[i], i + 1)
          if (end < 0) break
          value = src.slice(i, end + 1)
          i = end + 1
        }
      }
      attrs.set(name, value)
    }
    tags.push({attrs})
    open.lastIndex = i
  }
  return tags
}

/** The buttons whose aria-label names `label` as a translated string (`t('label')`). */
export function buttonsLabelled(src: string, label: string): ButtonTag[] {
  const said = [`t('${label}')`, `t("${label}")`]
  return buttonTags(src).filter((b) => said.some((s) => b.attrs.get('aria-label')?.includes(s)))
}

/** Why a button's tooltip is missing, or undefined when it has data-tip and no native title doubling it. */
export function tipProblem(button: ButtonTag): string | undefined {
  if (!button.attrs.get('data-tip')) return 'no data-tip'
  if (button.attrs.has('title')) return 'a native title as well as data-tip'
  return undefined
}
