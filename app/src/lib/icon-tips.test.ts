import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {buttonTags, buttonsLabelled, tipProblem} from './icon-tips.ts'

test('buttonTags reads attributes across lines, past arrow functions and spreads', () => {
  const src = `
    <button type="button" {...rest} aria-label={t('Close')} onClick={() => (a > b ? go({x: '}'}) : null)}
      data-tip={t('Close')}>
      <Icon />
    </button>
    <buttons-not />
    <button aria-label="Plain" title="Plain" />`
  const tags = buttonTags(src)
  assert.equal(tags.length, 2)
  assert.equal(tags[0].attrs.get('type'), '"button"')
  assert.equal(tags[0].attrs.get('data-tip'), "{t('Close')}")
  assert.equal(tags[1].attrs.get('title'), '"Plain"')
})

test('tipProblem names a missing data-tip and a doubled native title', () => {
  const [bare, both, good] = buttonTags(`
    <button aria-label={t('A')} title={t('A')}>
    <button aria-label={t('B')} data-tip={t('B')} title={t('B')}>
    <button aria-label={t('C')} data-tip={t('C')}>`)
  assert.equal(tipProblem(bare), 'no data-tip')
  assert.equal(tipProblem(both), 'a native title as well as data-tip')
  assert.equal(tipProblem(good), undefined)
})

// J57: the side panels' close buttons, the comment actions and the asset menus (Sanity's all have
// tooltips). A list of the buttons fixed, not a rule for every button in the repo.
const fixed: [file: string, label: string][] = [
  ['Comments.tsx', 'Close comments'],
  ['Comments.tsx', 'Open comment actions menu'],
  ['Comments.tsx', 'Mark comment as resolved'],
  ['HistoryPanel.tsx', 'Close history'],
  ['DocumentPane.tsx', 'Close validation'],
  ['DocumentPane.tsx', 'Document metadata'],
  ['IncomingReferences.tsx', 'Close incoming references'],
  ['PaperSidebar.tsx', 'Close document metadata'],
  ['FileBox.tsx', 'Open file options menu'],
  ['ImageBox.tsx', 'Open image options menu'],
]

for (const [file, label] of fixed) {
  test(`${file}: the "${label}" button shows a tooltip`, () => {
    const src = readFileSync(new URL(`../components/${file}`, import.meta.url), 'utf8')
    const buttons = buttonsLabelled(src, label)
    assert.ok(buttons.length > 0, `no button labelled ${label} in ${file}`)
    for (const b of buttons) assert.equal(tipProblem(b), undefined)
  })
}
