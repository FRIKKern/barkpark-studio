// J57: an icon button shows its tooltip through IconTips, which reads `data-tip`; a native
// `title` beside it would draw a second, browser tooltip. These read a component's source
// for the button that names a label, so a unit test can hold the listed buttons to that.

/** The source of the `<button …>…</button>` whose text names `label` (`t('Close comments')`), or undefined. */
export function buttonNaming(source: string, label: string): string | undefined {
  const at = source.indexOf(`t('${label}')`)
  if (at < 0) return undefined
  const start = source.lastIndexOf('<button', at)
  const end = source.indexOf('</button>', at)
  // A label outside any button (a heading after an earlier, closed button) names none.
  if (start < 0 || end < 0 || source.slice(start, at).includes('</button>')) return undefined
  return source.slice(start, end)
}

/** Why the button naming `label` would not show its tooltip, or undefined when it does. */
export function iconTipProblem(source: string, label: string): string | undefined {
  const button = buttonNaming(source, label)
  if (!button) return `no button names ${label}`
  if (!/\sdata-tip=\{/.test(button)) return `${label} has no data-tip`
  if (/\stitle=\{/.test(button)) return `${label} keeps a native title beside its data-tip`
  return undefined
}
