import {expect, test, type Request} from '../rig/test'
import {BACKEND_POLL, canvasFocusSettled, closeAndSettle, savesLanded, signInIfAsked, target} from '../rig/targets'

// Internal link in the body toolbar (#1885): Enter pressed while the search just typed is still
// on its way picks nothing. It linked the words to a row of the search before it.
// The second search is held (page.route), so the first one's rows are on screen for certain.
// The rows are found by how their name starts: posts by the same author are listed too.
const ID = 'post-16'
const FIRST = 'Ada'
const NEXT = 'Grace'

test.afterEach(async ({page}, info) => {
  if (info.project.name === 'sanity') return
  await closeAndSettle(page)
  await target(info).resetDoc(ID, 'post')
})

test('@local internal link: Enter while a new search is on its way links nothing, then the new answer can be picked', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name === 'sanity', 'ours: the reference has no internal link search in its toolbar')
  await t.resetDoc(ID, 'post')
  await page.goto(t.docPath('post', ID))
  await signInIfAsked(page)
  await t.settle(page)
  const field = page.locator('.body-canvas')
  const bar = field.getByRole('toolbar', {name: 'Formatting'})
  await expect(bar).toBeVisible({timeout: 15_000})

  // Select "16." at the end of the paragraph.
  await field.getByText('Body paragraph for post 16.').click()
  await expect(field.locator('.ProseMirror')).toBeFocused({timeout: 15_000})
  await canvasFocusSettled(page)
  await page.keyboard.press('End')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(() => page.evaluate(() => getSelection()?.toString()), {message: 'the words to link are selected'}).toBe('16.')

  // The first search is answered.
  // At this width the links are folded into the marks' "Show more", as in body-toolbar.spec.ts.
  await bar.getByRole('button', {name: 'Show more'}).first().click()
  await bar.locator('.body-more-item', {hasText: /^Internal link$/}).click()
  const box = page.getByRole('combobox', {name: 'Internal link'})
  await box.fill(FIRST)
  const old = page.getByRole('option', {name: /^Ada Lovelace/})
  await expect(old).toBeVisible({timeout: 10_000})

  // The second one is asked, and its answer held.
  let answer!: () => void
  const answered = new Promise<void>((r) => (answer = r))
  let held = 0
  const asksNext = (r: Request) => `${r.url()}${r.postData() ?? ''}`.includes(NEXT)
  await page.route('**/_serverFn/**', async (route) => {
    if (asksNext(route.request())) (held++, await answered)
    await route.continue()
  })
  try {
    await box.fill(NEXT)
    await expect.poll(() => held, {message: 'the new search is on its way'}).toBeGreaterThan(0)
    await expect(old, 'the rows of the search before are still shown').toBeVisible()
    await page.keyboard.press('Enter')
    // Without the fix this Enter picks the highlighted row of the search before: the search
    // closes and the words link to that row.
    await expect(box, 'Enter picked nothing: the search is still open').toBeVisible()
    await expect(field.locator('.ProseMirror [data-wikilink]')).toHaveCount(0)
    await expect(page.getByRole('status').filter({hasText: 'Searching…'})).toBeVisible()
  } finally {
    answer()
    await page.unrouteAll({behavior: 'wait'})
  }

  // The answer comes: the new row can be picked, and it is the one stored.
  const found = page.getByRole('option', {name: /^Grace Hopper/})
  await expect(found).toBeVisible({timeout: 10_000})
  await expect(old).toHaveCount(0)
  await found.click()
  await expect(field.locator('.ProseMirror [data-wikilink]').filter({hasText: '16.'})).toHaveCount(1)
  await savesLanded(page)
  const stored = async () => JSON.stringify(await t.docValue(ID, 'body'))
  await expect.poll(stored, BACKEND_POLL).toContain('"docId":"author-grace"')
  expect(await stored()).not.toContain('author-ada')
})
