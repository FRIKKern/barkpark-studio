import {expect, test} from '../rig/test'
import {BACKEND_POLL, bpRemove, closeAndSettle, savesLanded, signInIfAsked, target} from '../rig/targets'

// Create from a reference field that has never had a value, inside a list item (#1868): the new
// document opens, and the item keeps the link to it. The missing field was taken for a removed
// item, so the link was drawn but never saved: gone when the item was opened again.
const ID = `e2e-item-create-${Date.now().toString(36)}`
const NEW = `Created from an item ${Date.now().toString(36)}`
type Item = {_key: string; target?: string | {_ref?: string}}
let made: string | undefined

test.afterEach(async ({page}, info) => {
  if (info.project.name === 'sanity') return
  await closeAndSettle(page)
  await bpRemove(ID, 'post')
  if (made) await bpRemove(made, 'post')
})

test('@local create from an empty reference field in a list item: the item still links to the new document when opened again', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name === 'sanity', 'ours: the links array with a reference in it is a Barkpark fixture')
  const items = async () => (await t.docValue(ID, 'links')) as Item[] | undefined
  const linked = async () => {
    const value = (await items())?.find((x) => x._key === 'l1')?.target
    return typeof value === 'string' ? value : value?._ref
  }
  await t.draftOnly(ID, 'post', {title: 'A reference in a list item', slug: {_type: 'slug', current: ID}, links: [{_key: 'l1', kind: 'docLink', title: 'Further reading'}]})
  const before = await items()
  expect(before?.map((x) => x._key), 'the item is stored').toEqual(['l1'])
  expect(before![0], 'its reference field has never had a value').not.toHaveProperty('target')

  const openItem = async () => {
    await page.goto(t.docPath('post', ID))
    await signInIfAsked(page)
    await t.settle(page)
    await page.getByRole('tab', {name: 'Meta'}).click()
    await page.locator('#links .array-item-preview').first().click()
    const dialog = page.getByRole('dialog', {name: /^Links \//})
    await expect(dialog).toBeVisible()
    return dialog
  }

  // Type a title in the empty field and create the document.
  const item = await openItem()
  await item.locator('[id=\'links[_key=="l1"].target\']').click()
  await page.keyboard.type(NEW)
  // A post has two ways to start, so Create asks which.
  await item.getByRole('button', {name: 'Create…', exact: true}).click()
  await page.getByRole('menuitem', {name: 'Post', exact: true}).click()
  const opened = () => decodeURIComponent(page.url()).match(/;([0-9a-f]{8}-[0-9a-f-]{27}),[^;]*parentRefPath=/)?.[1]
  await expect.poll(opened, {message: 'the new document opens in the next pane'}).toBeTruthy()
  made = opened()!
  await expect.poll(() => t.docValue(made!, 'title'), {...BACKEND_POLL, message: 'the new document is stored'}).toBe(NEW)
  await savesLanded(page)

  // Without the fix the item is stored as before, with no target.
  await expect.poll(linked, {...BACKEND_POLL, message: 'the item stores the link to the new document'}).toBe(made)

  // And from a fresh page: the item shows the document it links to.
  const again = await openItem()
  const preview = again.locator('.ref-row').filter({has: page.locator(`a[href*="${made}"]`)})
  await expect(preview).toBeVisible()
  await expect(preview).toContainText(NEW)
})
