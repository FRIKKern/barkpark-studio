import {readFileSync} from 'node:fs'
import {expect, test} from '../rig/test'
import {bpMutateReviewed, target, closeAndSettle} from '../rig/targets'

// B13 (Barkpark-native, ours only; the Agency Studio's frontpage / siteSettings): a
// `singleton: true` type is no list. With no desk it sits under Settings and opens its
// one doc (id = the type) straight from the root, URL /structure/<type>. Its actions:
// Publish, Discard changes, History (restore) — no Duplicate, Delete or Unpublish.
// Missing, it opens empty and is created on the first edit. The reference has it too
// (reference/sanity/structure.ts, Sanity's singleton recipe): the desk test runs on both.
const ID = 'siteSettings'
const SEED = JSON.parse(readFileSync(new URL('../../fixtures/barkpark-only.ndjson', import.meta.url), 'utf8').split('\n').find((l) => l.includes(`"_id": "${ID}"`))!) as Record<string, unknown>
// The rig's writer: it waits out a 429 (the suite shares one token's budget).
// I6014: a publish in a fixture batch goes as its confirmed review (rig/targets.ts bpMutateReviewed).
const mutate = (mutations: unknown[]) => bpMutateReviewed(mutations)
// The seed, published, with no draft: before (a run before may have left one) and after.
const reset = async (info: Parameters<Parameters<typeof test.afterEach>[0]>[1]) => {
  if (target(info).name !== 'studio') return
  await mutate([{delete: {id: ID, type: ID, force: true}}]).catch(() => {}) // gone already is fine
  await mutate([{createOrReplace: SEED}, {publish: {id: ID, type: ID}}])
}
test.beforeEach(async ({}, info) => reset(info))
test.afterEach(async ({page}, info) => (await closeAndSettle(page), reset(info)))

test('@local B13: a singleton opens from Settings as its one doc; only publish, discard, restore', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name === 'sanity', 'its reset and edits are Barkpark writes')
  await page.goto('/structure')
  await t.settle(page)
  const types = page.locator('[data-pane="types"]')
  // A lane with freeform types the desk doesn't place adds a '…Rest' divider after it (B12).
  await expect(types.locator('div.desk-divider').first()).toHaveText('Settings')
  await expect(types.getByRole('link', {name: 'Site settings'})).toBeVisible()
  await types.getByRole('link', {name: 'Site settings'}).click()
  await expect(page).toHaveURL(/\/structure\/siteSettings$/)
  await expect(page.locator('[data-pane-index]')).toHaveCount(2) // the root and the doc: no list
  await expect(page.locator('[id="tagline"]')).toHaveValue(SEED.tagline as string)
  await page.locator('[id="tagline"]').fill('Edited as a singleton')
  await page.getByRole('button', {name: 'Open document actions', exact: true}).click()
  await expect(page.getByRole('menuitem')).toHaveText(['Discard changes'])
  await page.screenshot({path: 'evidence/B13-1-actions-studio.png'})
  await page.keyboard.press('Escape')
  await page.getByRole('button', {name: 'Show document actions'}).click()
  await expect(page.getByRole('menuitem', {name: 'History'})).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', {name: 'Publish', exact: true}).click()
  // I6014: Publish opens the full review; nothing is published until it is confirmed.
  await t.confirmPublish(page)
  // The status starts with the publisher's avatar (its initials), then the words.
  await expect(page.locator('.doc-footer .save-state-text')).toContainText('Last published')
  await page.goto('/structure/siteSettings?perspective=published')
  await t.settle(page)
  await expect(page.locator('.doc-footer')).toContainText('Last published')
  await expect(page.getByRole('button', {name: 'Unpublish'})).toHaveCount(0)

  // Missing: it opens empty (never "not found") and the first edit creates it.
  await mutate([{delete: {id: ID, type: ID, force: true}}])
  await page.waitForTimeout(600) // past the studio server's 500 ms read dedupe (server/barkpark.ts)
  await page.goto('/structure/siteSettings')
  await t.settle(page)
  await expect(page.getByText('The document was not found')).toHaveCount(0)
  await page.locator('[id="title"]').fill('Made by its first edit')
  await expect.poll(() => t.docValue(ID, 'title', ID), {timeout: 10_000}).toBe('Made by its first edit')
  await page.screenshot({path: 'evidence/B13-2-created-studio.png'})
})

test('@local B13: the Settings singleton and its dividers, as Sanity\'s', async ({page}, info) => {
  const t = target(info)
  await t.prepare(page.context())
  await page.goto('/structure')
  await t.settle(page)
  const root = t.pane(page, 0)
  const row = root.getByRole('link', {name: 'Site settings'})
  await expect(row).toBeVisible()
  // Row to row across a divider (measured at 1440): titled 45 px (11, the title's 19 px
  // line, 6, the 1 px line, 8), plain 9 px (4, the line, 4).
  const gaps = await root.evaluate((el) => {
    const links = [...el.querySelectorAll('a')].filter((a) => a.getBoundingClientRect().height > 0)
    const i = links.findIndex((a) => a.textContent?.trim() === 'Site settings')
    const box = (k: number) => links[k].getBoundingClientRect()
    return [Math.round(box(i).top - box(i - 1).bottom), Math.round(box(i + 1).top - box(i).bottom)]
  })
  expect(gaps, 'gaps over the Settings divider and the plain one').toEqual([45, 9])
  await expect(row.locator('svg'), 'the chevron: the row opens a pane').toHaveCount(1)
  await row.click()
  await expect(page).toHaveURL(/\/structure\/siteSettings$/)
  await expect(page.locator('[data-pane-index]')).toHaveCount(2)
  await expect(t.field(page, 'tagline')).toHaveValue(SEED.tagline as string)
  // An S.document() child: the form only (no view tabs, so no split), and no type name
  // over the title (the doc's id is its type).
  const doc = t.pane(page, 1)
  await expect(doc.getByRole('tab')).toHaveCount(0)
  await expect(page.getByRole('button', {name: 'Split pane right'})).toHaveCount(0)
  await expect(doc.getByText('Site settings', {exact: true})).toHaveCount(0)
  await page.screenshot({path: `evidence/B13-3-desk-${t.name}.png`})
})
