import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'

const css = readFileSync(new URL('../barkifacts.css', import.meta.url), 'utf8')
const pane = readFileSync(new URL('../components/BarkifactsPane.tsx', import.meta.url), 'utf8')
const root = readFileSync(new URL('../routes/__root.tsx', import.meta.url), 'utf8')

test('Barkifacts uses all five BarkUI palettes with Studio appearance and more contrast', () => {
  const inks = {
    neutral: 'light-dark(hsl(0 0% 3.9%), hsl(0 0% 95%))',
    moss: 'light-dark(hsl(151.96 71.81% 29.22%), hsl(152.92 60% 52.94%))',
    ember: 'light-dark(hsl(19.33 71.29% 40.98%), hsl(19.01 78.89% 64.71%))',
    tide: 'light-dark(hsl(191.6 80.95% 28.82%), hsl(193.27 62.43% 64.51%))',
    charple: 'light-dark(hsl(282.39 44.23% 40.78%), hsl(282.76 81.31% 79.02%))',
  }
  for (const [theme, ink] of Object.entries(inks)) {
    const block = css.split('[data-bp-theme="' + theme + '"]')[1]?.split('}')[0]
    assert.ok(block?.includes(ink), theme)
  }
  assert.match(css, /@media \(prefers-contrast: more\)\s*\{[^}]*--bp-frame-width:\s*2px/)
  assert.match(root, /href:\s*barkifactsCss/)
})

test('Barkifacts shares knit frames and inset-free focus outlines across controls and navigation', () => {
  assert.match(pane, /className="barkifacts-knit barkifacts-preview"/)
  assert.match(pane, /className="barkifacts-knit"[^>]*><input/)
  assert.match(pane, /className="barkifacts-knit"[^>]*><textarea/)
  assert.match(css, /\.barkifacts :is\(button, \.barkifacts-knit\)::before,\s*\.navbar a\[data-barkifacts\]::before/)
  assert.match(css, /clip-path:\s*var\(--bp-stair\)/)
  assert.match(css, /var\(--bark-knit,\s*3px\)/)
  assert.match(css, /:focus-visible[\s\S]*?outline-offset:\s*3px/)
  assert.doesNotMatch(css, /border-radius:\s*(?!0\b)\d|var\(--[^)]*(?:red|danger)[^)]*\)/)
})
