import {expect, test} from '../rig/test'
import {BACKEND_POLL, bpBase, bpDataset, bpRemove, closeAndSettle, signInIfAsked, target} from '../rig/targets'

// A reply whose answer got lost (#1884): Barkpark has stored it, Studio says it failed and keeps
// the words. Send again posted it a second time. The lost answer is made here: the request goes
// through to the studio server, and only its answer is dropped on the way back.
const RUN = Date.now().toString(36)
const ID = `e2e-reply-${RUN}`
const ROOT = `Is this the final title? ${RUN}`
const REPLY = `Yes, it is final. ${RUN}`
type Stored = {_id: string; _publishedId?: string; message: string; parentCommentId?: string}

const comments = async (): Promise<Stored[]> => {
  const res = await fetch(`${bpBase()}/v1/data/query/${bpDataset()}/studioComment?perspective=drafts&limit=50&filter[documentId][eq]=${ID}`, {headers: {authorization: `Bearer ${process.env.BARKPARK_TOKEN}`}})
  if (!res.ok) throw new Error(`reading the comments → ${res.status}`)
  return ((await res.json()) as {result: {documents: Stored[]}}).result.documents
}
const replies = async () => (await comments()).filter((c) => c.parentCommentId).map((c) => c.message)

test.afterEach(async ({page}, info) => {
  if (info.project.name === 'sanity') return
  await closeAndSettle(page)
  for (const c of await comments()) await bpRemove(c._publishedId ?? c._id.replace(/^drafts\./, ''), 'studioComment')
  await bpRemove(ID, 'post')
})

test('@local a reply stored while its answer was lost: Send again finds it and posts no second one', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name === 'sanity', 'ours: the reference cannot save a comment')
  await t.draftOnly(ID, 'post', {title: 'A thread with one reply', slug: {_type: 'slug', current: ID}})
  await page.goto(t.docPath('post', ID))
  await signInIfAsked(page)
  await t.settle(page)

  // A comment on the title, which opens the thread in the panel.
  const field = page.locator('.field:has([id="title"])')
  await field.hover()
  await field.getByRole('button', {name: 'Add comment'}).click()
  await page.getByRole('textbox', {name: 'Add comment to Title'}).fill(ROOT)
  await page.keyboard.press('Enter')
  const panel = page.getByRole('complementary', {name: 'Comments'})
  await expect(panel.locator('.comment-item').filter({hasText: ROOT})).toHaveCount(1)

  // The reply reaches the server, its answer does not reach the page.
  let lost = 0
  await page.route('**/_serverFn/**', async (route) => {
    const r = route.request()
    if (lost || r.method() !== 'POST' || !(r.postData() ?? '').includes('parentCommentId')) return route.continue()
    lost++
    const answer = await route.fetch()
    expect(answer.ok(), 'the server took the reply').toBe(true)
    await route.abort('failed')
  })
  const box = panel.getByRole('textbox', {name: 'Reply', exact: true})
  await box.fill(REPLY)
  await page.keyboard.press('Enter')
  await expect(page.locator('.toast').filter({hasText: 'Failed to send.'})).toBeVisible()
  expect(lost, 'one answer was dropped').toBe(1)
  await expect.poll(replies, {...BACKEND_POLL, message: 'the first try is stored'}).toEqual([REPLY])
  await expect(box, 'the words are kept').toHaveValue(REPLY)
  await page.unrouteAll({behavior: 'wait'})

  // Send again: the box clears, as after any send.
  await box.focus()
  await page.keyboard.press('Enter')
  await expect(box).toHaveValue('')
  // Without the fix there are two of it now: stored, and in the thread.
  expect(await replies(), 'one reply is stored').toEqual([REPLY])
  await expect(panel.locator('.comment-item').filter({hasText: REPLY})).toHaveCount(1)

  // The same words sent again on purpose are a new reply.
  await box.fill(REPLY)
  await page.keyboard.press('Enter')
  await expect(box).toHaveValue('')
  await expect.poll(replies, BACKEND_POLL).toEqual([REPLY, REPLY])
})
