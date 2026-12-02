import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {iconTipProblem} from './icon-tips.ts'

// J57: the side panels' close buttons, the comment actions and the asset menus show Sanity's
// hover and focus tooltip (data-tip), without a duplicate native title. A list, not a repo-wide rule.
const fixed: [file: string, labels: string[]][] = [
  ['Comments.tsx', ['Close comments', 'Open comment actions menu', 'Mark comment as resolved']],
  ['HistoryPanel.tsx', ['Close history']],
  ['DocumentPane.tsx', ['Close validation', 'Document metadata']],
  ['IncomingReferences.tsx', ['Close incoming references']],
  ['PaperSidebar.tsx', ['Close document metadata']],
  ['FileBox.tsx', ['Open file options menu']],
  ['ImageBox.tsx', ['Open image options menu']],
]

test('each listed icon button carries data-tip and no native title', () => {
  for (const [file, labels] of fixed) {
    const source = readFileSync(new URL(`../components/${file}`, import.meta.url), 'utf8')
    for (const label of labels) assert.equal(iconTipProblem(source, label), undefined, file)
  }
})

test('the check finds a missing data-tip and a leftover title', () => {
  const button = (attrs: string) => `<h2>{t('Other')}</h2><button type="button" ${attrs} aria-label={t('Close')} onClick={onClose}><Close /></button>`
  assert.equal(iconTipProblem(button(''), 'Close'), 'Close has no data-tip')
  assert.equal(iconTipProblem(button("data-tip={t('Close')} title={t('Close')}"), 'Close'), 'Close keeps a native title beside its data-tip')
  assert.equal(iconTipProblem(button("data-tip={t('Close')}"), 'Close'), undefined)
  assert.equal(iconTipProblem(button(''), 'Missing'), 'no button names Missing')
  assert.equal(iconTipProblem(button("data-tip={t('Close')}") + "<h2>{t('Later')}</h2>", 'Later'), 'no button names Later')
})
