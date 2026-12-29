import {expect, test, type Page, type TestInfo} from '../rig/test'
import {BACKEND_POLL, bpMutate, bpRemove, closeAndSettle, savesLanded, signInIfAsked, target} from '../rig/targets'

// Moving a list row while someone else edits the same list (#1882). The drop used the list as it
// was when the move began: it put the other editor's old words back, or, from the keyboard,
// stored an empty place. The other editor is a write from outside this browser; the move goes on
// only once their words are on this page.
const RUN = Date.now().toString(36)
const [A, B, C] = ['First point', 'Second point', 'Third point']
const REWORDED = 'Third point, reworded by someone else'
let id = ''

test.afterEach(async ({page}, info) => {
  if (info.project.name === 'sanity') return
  await page.mouse.up()
  await closeAndSettle(page)
  await bpRemove(id, 'post')
})

const shown = (page: Page) => page.locator('input[id^="highlights["]').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))
const theirs = (highlights: string[]) => bpMutate([{patch: {id, type: 'post', set: {highlights}}}])

async function openList(page: Page, info: TestInfo, name: string) {
  const t = target(info)
  id = `e2e-move-${name}-${RUN}`
  await t.draftOnly(id, 'post', {title: 'A list two people edit', slug: {_type: 'slug', current: id}, highlights: [A, B, C]})
  await page.goto(t.docPath('post', id))
  await signInIfAsked(page)
  await t.settle(page)
  await page.getByRole('tab', {name: 'Meta'}).click()
  await expect.poll(() => shown(page)).toEqual([A, B, C])
  await page.locator('#highlights').scrollIntoViewIfNeeded()
  return {stored: () => t.docValue(id, 'highlights'), handles: page.locator('#highlights .drag-handle')}
}

test('@local drag a row while someone rewords another: the drop moves the row and keeps their words', async ({page}, info) => {
  test.skip(info.project.name === 'sanity', 'ours: the other editor writes to Barkpark')
  const {stored, handles} = await openList(page, info, 'drag')

  // Take the first row and hold it below the middle of the second.
  const from = (await handles.nth(0).boundingBox())!
  const over = (await page.locator('#highlights .array-row').nth(1).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, over.y + over.height - 3, {steps: 8})
  await expect.poll(() => shown(page), {message: 'the row is held in the second place'}).toEqual([B, A, C])

  // Someone rewords the third row; their words are drawn while the button is still down.
  await theirs([A, B, REWORDED])
  await expect.poll(() => shown(page), {...BACKEND_POLL, message: 'their words are shown during the drag'}).toEqual([B, A, REWORDED])
  await page.mouse.up()
  await savesLanded(page)

  // Without the fix the third row is the old "Third point" again, on the page and stored.
  await expect.poll(stored, {...BACKEND_POLL, message: 'the move is stored with their words'}).toEqual([B, A, REWORDED])
  expect(await shown(page)).toEqual([B, A, REWORDED])
})

test('@local a row lifted from the keyboard when someone removes another: no empty row, and the next move is saved', async ({page}, info) => {
  test.skip(info.project.name === 'sanity', 'ours: the other editor writes to Barkpark')
  const {stored, handles} = await openList(page, info, 'keys')
  await handles.nth(2).focus()
  await page.keyboard.press('Space')
  await expect(handles.nth(2), 'the third row is lifted').toHaveAttribute('aria-pressed', 'true')

  // Someone removes the first row. Without the fix the move goes on in the third place, which is
  // no longer there: the next Space drops, and an empty place is stored after the two rows.
  await theirs([B, C])
  await expect.poll(() => shown(page), {...BACKEND_POLL, message: 'the two rows left'}).toEqual([B, C])
  await expect(handles.nth(1), 'the caret stays on the row it was on').toBeFocused()
  // True without the fix too, since the third place was the lifted one. The next move is the proof.
  await expect(handles.nth(1), 'this row is not lifted').toHaveAttribute('aria-pressed', 'false')

  // The same row again: lifted, one up, dropped.
  for (const key of ['Space', 'ArrowUp', 'Space']) await page.keyboard.press(key)
  await savesLanded(page)
  await expect.poll(stored, {...BACKEND_POLL, message: 'the next move is stored, with no empty place'}).toEqual([C, B])
  expect(await shown(page)).toEqual([C, B])
})
