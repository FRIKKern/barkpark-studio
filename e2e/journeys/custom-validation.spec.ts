import {expect, test, type Page} from '../rig/test'
import {bpMutate, bpRemove, closeAndSettle, savesLanded, signInIfAsked, target} from '../rig/targets'

// Publish is busy only while the async rule's Promise is out: 300 ms after the typing settles
// (app/src/lib/use-custom-rules.ts SETTLE_MS) for 500 ms (studio.config.tsx). Recorded in the
// page as it happens, so a slow runner's polls cannot step over the whole window.
const watchBusy = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as {busySeen?: boolean; busyWatch?: MutationObserver}
    w.busyWatch?.disconnect()
    w.busySeen = false
    w.busyWatch = new MutationObserver(() => void (document.querySelector('button.publish[aria-busy="true"]') && (w.busySeen = true)))
    w.busyWatch.observe(document, {subtree: true, childList: true, attributes: true, attributeFilter: ['aria-busy']})
  })
const busySeen = (page: Page) => expect.poll(() => page.evaluate(() => (window as unknown as {busySeen?: boolean}).busySeen)).toBe(true)

// task-01b4134d487dd298: Sanity's Rule.custom from the studio config (app/src/studio.config.tsx,
// as reference/sanity/schemaTypes/post.ts): a document rule gates Publish, and a rule answering
// with a Promise holds it ("Validating…") until its answer. Studio only. A scratch post, removed after.
test('custom rules: a document rule gates Publish; an async rule says Validating… then its answer', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name === 'sanity', 'ours: the studio config')
  const id = `post-custom-${Date.now().toString(36)}`
  await bpMutate([{createOrReplace: {_id: id, _type: 'post', title: 'Custom rules', slug: id, featured: true}}])
  try {
    await t.prepare(page.context())
    await page.goto(t.docPath('post', id))
    await signInIfAsked(page)
    await t.settle(page)
    const publish = page.getByRole('button', {name: 'Publish', exact: true}).last()
    // The document rule: featured, no excerpt.
    await expect(publish).toBeDisabled()
    await page.getByRole('button', {name: 'Validation'}).first().click()
    const panel = page.getByRole('complementary', {name: 'Validation'})
    await expect(panel).toContainText('A featured post needs an excerpt')
    // task-511f4dd5b053fe4d: as Sanity's, a document rule's item is its message alone (no
    // "Post" line above it), and picking it goes nowhere: the group stays as it was.
    const docItem = panel.getByRole('button').filter({hasText: 'A featured post needs an excerpt'})
    await expect(docItem).toHaveText('A featured post needs an excerpt')
    const shownGroup = await page.getByRole('tab', {selected: true}).filter({hasText: /^(All fields|Content|Meta|Promotion)/}).textContent()
    await docItem.click()
    await expect(page.getByRole('tab', {selected: true}).filter({hasText: /^(All fields|Content|Meta|Promotion)/})).toHaveText(shownGroup!)
    await t.field(page, 'excerpt').fill('Now it has one.')
    await expect(panel).not.toContainText('A featured post needs an excerpt')
    // The async rule: Validating… (Publish held), then its answer.
    await page.getByRole('tab', {name: /^Meta/}).click()
    await watchBusy(page)
    await t.field(page, 'featuredNote').fill('TODO: check')
    await busySeen(page)
    await expect(publish).toBeDisabled()
    await expect(panel).toContainText('Remove the TODO before publishing')
    await expect(publish).not.toHaveAttribute('aria-busy')
    // task-4090c58c3d43fe67: an edit keeps the last answer until the next one, as Sanity's: on
    // no frame does the error leave the panel or Publish come back on (it said "No validation
    // errors" and lit Publish for ~300 ms).
    await panel.evaluate((list) => {
      const w = window as unknown as {lost?: number}
      w.lost = 0
      const pub = [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Publish').pop()!
      const until = performance.now() + 1500
      const frame = () => {
        if (!list.isConnected || !list.textContent?.includes('Remove the TODO before publishing') || !pub.disabled) w.lost!++
        if (performance.now() < until) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
    await watchBusy(page)
    await t.field(page, 'featuredNote').press('End')
    await page.keyboard.type(' again')
    // Watched until the edit's own answer is in: the rule runs 300 ms after the typing settles
    // (app/src/lib/use-custom-rules.ts SETTLE_MS) and answers 500 ms later (studio.config.tsx),
    // Publish busy meanwhile; nothing in the rules moves after that. Its save landed too.
    await busySeen(page)
    await expect(publish).not.toHaveAttribute('aria-busy')
    await savesLanded(page)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))))
    expect(await page.evaluate(() => (window as unknown as {lost: number}).lost)).toBe(0)
    await expect(panel).toContainText('Remove the TODO before publishing')
    // task-17c587477e6bfe1c: picking a problem is a step in history, as Sanity's: the URL names
    // the field (path=featuredNote, so a reload or a copied link lands on it), and Back undoes only that.
    await t.field(page, 'reviewNote').click()
    await expect(page).toHaveURL(/[,;]path=reviewNote(?:[,&]|$)/)
    await panel.getByRole('button').filter({hasText: 'Remove the TODO before publishing'}).click()
    await expect(page).toHaveURL(/[,;]path=featuredNote(?:[,&]|$)/)
    await expect(t.field(page, 'featuredNote')).toBeFocused()
    await page.goBack()
    await expect(page).toHaveURL(/[,;]path=reviewNote(?:[,&]|$)/) // the field before the jump
    await expect(panel).toBeVisible()
  } finally {
    await closeAndSettle(page)
    await bpRemove(id, 'post')
  }
})
