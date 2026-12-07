import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {openingTag} from './jsx-tag.ts'

// J57: Sanity shows a tooltip on its inspector close buttons, comment menus and asset menus.
// IconTips (components/Tip.tsx) shows one for any button with data-tip, so each of these
// carries it, and no native title beside it (two tips at once). A list of the buttons fixed,
// not a repo-wide rule.
const components = new URL('../components/', import.meta.url)
const read = (file: string) => readFileSync(new URL(file, components), 'utf8')

const buttons: [file: string, label: string][] = [
  ['Comments.tsx', "aria-label={t('Close comments')}"],
  ['Comments.tsx', "aria-label={t('Open comment actions menu')}"],
  ['Comments.tsx', "aria-label={resolved ? t('Re-open') : t('Mark comment as resolved')}"],
  ['HistoryPanel.tsx', "aria-label={t('Close history')}"],
  ['DocumentPane.tsx', "aria-label={t('Close validation')}"],
  ['DocumentPane.tsx', "aria-label={t('Document metadata')}"],
  ['IncomingReferences.tsx', "aria-label={t('Close incoming references')}"],
  ['PaperSidebar.tsx', "aria-label={t('Close document metadata')}"],
  ['FileBox.tsx', "aria-label={t('Open file options menu')}"],
  ['ImageBox.tsx', "aria-label={t('Open image options menu')}"],
]

test('openingTag reads the whole tag, past an arrow in a handler and across lines', () => {
  const src = `<div>\n  <button\n    type="button"\n    aria-label={t('Close')}\n    onClick={() => close()}\n  >\n    <X />\n  </button>\n</div>`
  assert.equal(openingTag(src, "aria-label={t('Close')}"), `<button\n    type="button"\n    aria-label={t('Close')}\n    onClick={() => close()}\n  >`)
  assert.equal(openingTag(src, "aria-label={t('Open')}"), undefined)
  // The needle in a button's children is not in its opening tag.
  assert.equal(openingTag('<button type="button">Close</button>', 'Close'), undefined)
})

test('J57: the side panel close buttons, comment actions and asset menus show a tooltip', () => {
  for (const [file, label] of buttons) {
    const tag = openingTag(read(file), label)
    assert.ok(tag, `${file}: no button with ${label}`)
    assert.match(tag, /\sdata-tip=\{/, `${file}: ${label} has no data-tip`)
    assert.doesNotMatch(tag, /\stitle=/, `${file}: ${label} keeps a native title beside its tooltip`)
  }
})
