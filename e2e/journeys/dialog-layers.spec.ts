import {expect, test, type Locator} from '../rig/test'
import {bpBase, bpDataset, bpMutate, bpRemove, closeAndSettle, savesLanded, signInIfAsked, target} from '../rig/targets'

// Dialogs asked for outside a document pane (#1854): in Compare versions, and in a comment's
// composer. Both are drawn straight on the page, a dialog looked for the pane around it, found
// none and drew nothing: the button did nothing at all.
const RUN = Date.now().toString(36)
let id = ''

test.afterEach(async ({page}, info) => {
  if (info.project.name === 'sanity') return
  await closeAndSettle(page)
  await bpRemove(id, 'post')
})

/** What a click in the middle of `box` would land on is in it: nothing lies over it. */
const onTop = (box: Locator) =>
  box.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
  })

test('@local Compare versions: Select on the image of the draft opens the picker over the comparison, Escape goes back to it', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name === 'sanity', 'ours: our comparison and our picker')
  id = `e2e-compare-${RUN}`
  const title = 'Compared in two versions'
  await bpMutate([{createOrReplace: {_id: id, _type: 'post', title, slug: {_type: 'slug', current: id}}, publish: true}])
  await bpMutate([{patch: {id, type: 'post', set: {title: `${title}, edited`}}}])
  await expect.poll(() => t.versions(id), {message: 'a published version and a draft'}).toEqual({published: title, draft: `${title}, edited`})
  await page.goto(t.docPath('post', id))
  await signInIfAsked(page)
  await t.settle(page)
  await page.getByRole('button', {name: 'Show document actions'}).click()
  await page.getByRole('menuitem', {name: 'Compare versions'}).click()
  const compare = page.getByTestId('compare-versions')
  const draft = compare.locator('[data-side=draft]')
  await expect(draft.locator('[id="title"]')).toHaveValue(`${title}, edited`)

  const select = draft.locator('fieldset.field').filter({has: page.locator('[id="mainImage"]')}).getByRole('button', {name: 'Select', exact: true})
  await select.click()
  // Without the fix no dialog is drawn.
  const picker = page.getByRole('dialog', {name: /^Select image for/})
  await expect(picker, 'the picker opens').toBeVisible()
  expect(await onTop(picker), 'over the comparison, not behind it').toBe(true)
  await page.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
  await expect(compare, 'the comparison is still open').toBeVisible()
  await expect(select).toBeFocused()
})

test('@local a half-written comment: Escape asks before it is thrown away, Cancel keeps the words, Discard drops them', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name === 'sanity', 'ours: the reference cannot save a comment')
  id = `e2e-discard-${RUN}`
  await t.draftOnly(id, 'post', {title: 'A comment not sent', slug: {_type: 'slug', current: id}})
  await page.goto(t.docPath('post', id))
  await signInIfAsked(page)
  await t.settle(page)
  const field = page.locator('.field:has([id="title"])')
  await field.hover()
  await field.getByRole('button', {name: 'Add comment'}).click()
  const box = page.getByRole('textbox', {name: 'Add comment to Title'})
  await expect(box).toBeFocused()
  await page.keyboard.type('Half a thought')
  await expect(box).toHaveValue('Half a thought')

  await page.keyboard.press('Escape')
  // Without the fix no question is drawn.
  const question = page.getByRole('dialog', {name: 'Discard comment?'})
  await expect(question, 'the question opens').toBeVisible()
  expect(await onTop(question), 'over the comment box').toBe(true)
  await question.getByRole('button', {name: 'Cancel', exact: true}).click()
  await expect(question).toHaveCount(0)
  await expect(box).toHaveValue('Half a thought')
  await expect(box).toBeFocused()

  await page.keyboard.press('Escape')
  await question.getByRole('button', {name: 'Discard', exact: true}).click()
  await expect(question).toHaveCount(0)
  await expect(box).toHaveCount(0)
  // Nothing was sent on the way.
  await savesLanded(page)
  const res = await fetch(`${bpBase()}/v1/data/query/${bpDataset()}/studioComment?perspective=drafts&limit=10&filter[documentId][eq]=${id}`, {headers: {authorization: `Bearer ${process.env.BARKPARK_TOKEN}`}})
  expect(res.status, 'the comments could be read').toBe(200)
  expect(((await res.json()) as {result: {documents: unknown[]}}).result.documents).toEqual([])
})
