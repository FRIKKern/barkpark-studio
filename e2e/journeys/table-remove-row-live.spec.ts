import {expect, test, type Page, type TestInfo} from '../rig/test'
import {BACKEND_POLL, bpMutate, bpRemove, closeAndSettle, savesLanded, signInIfAsked, target} from '../rig/targets'
import {schemaHasField} from '../rig/schema'

// Remove row in a table field while someone else changes the table (#1883): the question is about
// the row whose menu was opened, not about the place it had. Confirming removed whatever row had
// moved into that place. The other editor is a write from outside this browser, and Confirm is
// pressed only once their table is on this page.
const RUN = Date.now().toString(36)
type Row = {_type: 'tableRow'; _key: string; cells: string[]}
const row = (key: string, ...cells: string[]): Row => ({_type: 'tableRow', _key: key, cells})
const A = row('a', 'Small', '88')
const B = row('b', 'Medium', '96')
const ABOVE = row('x', 'Size', 'Chest')
let id = ''

test.afterEach(async ({page}, info) => {
  if (info.project.name === 'sanity') return
  await closeAndSettle(page)
  await bpRemove(id, 'fieldTypes')
})

const write = (...rows: Row[]) => bpMutate([{createOrReplace: {_id: id, _type: 'fieldTypes', title: 'Remove a row', sizeChart: {_type: 'table', rows}}}])
// By selector, not role: the cells lie behind the open question.
const shown = (page: Page) => page.locator('[id="sizeChart"] input.table-cell').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))
const cells = (...rows: Row[]) => rows.flatMap((r) => r.cells)

/** Open the table with A and B, and ask to remove A. */
async function askToRemoveA(page: Page, info: TestInfo, name: string) {
  const t = target(info)
  id = `e2e-remove-row-${name}-${RUN}`
  expect(await schemaHasField('fieldTypes', 'sizeChart'), 'the dataset has the table field (seed with --schemas)').toBe(true)
  await write(A, B)
  await page.goto(t.docPath('fieldTypes', id))
  await signInIfAsked(page)
  await t.settle(page)
  await expect.poll(() => shown(page)).toEqual(cells(A, B))
  await page.locator('[id="sizeChart"]').getByRole('button', {name: 'Row 1', exact: true}).click()
  await page.getByRole('menuitem', {name: 'Remove row'}).click()
  const question = page.getByRole('dialog', {name: 'Remove row'})
  await expect(question).toContainText('Are you sure you want to remove this row?')
  const keys = async () => ((await t.docValue(id, 'sizeChart', 'fieldTypes')) as {rows?: Row[]} | undefined)?.rows?.map((r) => r._key)
  return {question, keys}
}

test('@local remove row: someone removes that row first, so confirming removes nothing and says so', async ({page}, info) => {
  test.skip(info.project.name === 'sanity', 'ours: the reference studio has no table plugin installed')
  const {question, keys} = await askToRemoveA(page, info, 'gone')
  await write(B)
  await expect.poll(() => shown(page), {...BACKEND_POLL, message: 'their table is shown behind the question'}).toEqual(cells(B))
  await expect(question).toBeVisible()
  await question.getByRole('button', {name: 'Confirm'}).click()
  await expect(question).toBeHidden()
  await savesLanded(page)

  // Without the fix B, now in A's place, is removed, and the table with it.
  expect(await keys(), 'the other row is still stored').toEqual(['b'])
  expect(await shown(page)).toEqual(cells(B))
  await expect(page.locator('.toast').filter({hasText: 'The row could not be identified. Nothing was removed.'})).toBeVisible()
})

test('@local remove row: someone adds a row above, and confirming still removes the row that was chosen', async ({page}, info) => {
  test.skip(info.project.name === 'sanity', 'ours: the reference studio has no table plugin installed')
  const {question, keys} = await askToRemoveA(page, info, 'moved')
  await write(ABOVE, A, B)
  await expect.poll(() => shown(page), {...BACKEND_POLL, message: 'their table is shown behind the question'}).toEqual(cells(ABOVE, A, B))
  await expect(question).toBeVisible()
  await question.getByRole('button', {name: 'Confirm'}).click()
  await expect(question).toBeHidden()
  await savesLanded(page)

  // Without the fix the row they added is removed, and the chosen one stays: ['a', 'b'].
  await expect.poll(keys, {...BACKEND_POLL, message: 'the chosen row is the one removed'}).toEqual(['x', 'b'])
  expect(await shown(page)).toEqual(cells(ABOVE, B))
})
