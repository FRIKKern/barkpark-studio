import {expect, test} from '../rig/test'
import {target, BACKEND_POLL, closeAndSettle} from '../rig/targets'
import {referenceHold} from '../rig/reference'

// J19, keyboard only on both studios: global search → open → edit → publish.
// Proof of publish is the backend's published document, not the UI.
const ID = 'post-12'
const TITLE = 'Fixture post 12'

// Put back only by the tests that type into it: a restore is a Barkpark write and a publish.
let edited = false
test.afterEach(async ({page}, info) => {
  await closeAndSettle(page)
  if (edited) await target(info).restore(ID, {title: TITLE})
  edited = false
})

// @local: what it checks shows on screen when it breaks (CI's 5 s per journey rule).
test('@local J19: search recovery and visible keyboard selection', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name !== 'studio', 'Candidate failure and scrolling regression; reference comparison is recorded separately')
  await page.setViewportSize({width: 1440, height: 450})
  await t.prepare(page.context())
  await page.goto('/structure')
  await t.settle(page)
  await page.keyboard.press('ControlOrMeta+k')
  if (t.name === 'studio') {
    await page.route('**/_serverFn/**', (route) => route.request().method() === 'GET' ? route.abort('failed') : route.continue())
    await page.keyboard.type('j19x')
    await expect(page.getByRole('alert')).toContainText('Could not fetch search results')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/structure$/)
    await page.unroute('**/_serverFn/**')
    const retry = page.getByRole('button', {name: 'Retry search'})
    for (let i = 0; i < 6 && !(await retry.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(retry).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', {name: 'Search'}).getByText('No results found')).toBeVisible()
    await expect(page.getByRole('combobox')).toBeFocused()
    await page.keyboard.press('ControlOrMeta+a')
    // A short window reaches clipped rows with fewer key round-trips.
    await page.keyboard.type('Fixture post')
    // Every "Fixture …" doc matches (Sanity ORs the words); posts match both words in the title, so they lead.
    const options = page.getByRole('option')
    await expect(options.nth(30)).toBeAttached()
    await expect(options.nth(29)).toContainText('Fixture post')
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown')
    await expect.poll(() => page.getByRole('option', {selected: true}).evaluate((el) => {
      const row = el.getBoundingClientRect()
      const list = el.closest('[role="listbox"]')!.getBoundingClientRect()
      return row.top >= list.top && row.bottom <= list.bottom
    }), {intervals: [50]}).toBe(true)
    await expect(page.getByRole('combobox')).toBeFocused()
  }
})

test('J19: keyboard only — search, open, edit, publish', async ({page}, info) => {
  const t = target(info)
  edited = true
  await t.prepare(page.context())
  await page.goto('/structure')
  await t.settle(page)
  await referenceHold(page, page.getByRole('link', {name: 'Post', exact: true}))
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('post 12')
  await expect(page.getByText('Fixture post 12', {exact: true}).first()).toBeVisible()
  if (t.name === 'sanity') await page.waitForTimeout(1500) // its results settle after a refetch
  await referenceHold(page, page.getByText('Fixture post 12', {exact: true}).first())
  await page.keyboard.press('Enter') // the first result is active in both studios
  await expect.poll(() => decodeURIComponent(new URL(page.url()).pathname), {intervals: [50]}).toBe(`/structure/post;${ID}`)
  await referenceHold(page, t.field(page, 'title'), TITLE)

  // Sanity now focuses its field-group tabs; the title is reachable by Tab
  // (four presses in the 7 October reference). Ours focuses the title directly.
  if (t.name === 'sanity') {
    for (let i = 0; i < 12 && !(await t.field(page, 'title').evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
  }
  await expect(t.field(page, 'title')).toBeFocused()
  // Tab into an input selects its text, and macOS's End doesn't move the caret in an
  // input: typing then replaced the title (" kb" on Sanity's side). Cmd+→ goes to the end.
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End')
  await page.keyboard.type(' kb')
  await referenceHold(page, t.field(page, 'title'), `${TITLE} kb`)
  if (t.name === 'sanity') {
    await expect.poll(() => t.docValue(ID, 'title'), BACKEND_POLL).toBe(`${TITLE} kb`)
    await expect(page.getByRole('button', {name: 'Publish', exact: true})).toBeEnabled()
  }
  await page.keyboard.press('Control+Alt+p')
  // I6014: ours opens the full review, its Cancel focused; the keyboard confirms it (Tab to
  // "Publish this version" once the review is read, then Enter), and the dialog hands focus back.
  if (info.project.name === 'studio') {
    const confirm = page.getByTestId('publish-review-confirm')
    await expect(confirm).toBeEnabled({timeout: 10_000})
    await page.keyboard.press('Tab')
    await expect(confirm).toBeFocused()
    await page.keyboard.press('Enter')
  } else await t.confirmPublish(page)

  await expect.poll(() => t.publishedTitle(ID), BACKEND_POLL).toBe(`${TITLE} kb`)
  await expect(t.field(page, 'title'), 'F6: focus stays in the field').toBeFocused()
  await referenceHold(page, t.field(page, 'title'), `${TITLE} kb`)
})

// The caret lands in the opened doc's first field however long its read takes: it
// used to give up after 5 s and leave it on the page body (CI's slow reads, J19).
test('@local J19: a slow doc read still puts the caret in its first field', async ({page}, info) => {
  const t = target(info)
  test.setTimeout(60_000)
  test.skip(t.name !== 'studio', 'ours: the read is slowed in the studio')
  await t.prepare(page.context())
  await page.goto('/structure')
  await t.settle(page)
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('post 12')
  await expect(page.getByText('Fixture post 12', {exact: true}).first()).toBeVisible()
  // Every request from here takes 6 s (CI's slow Barkpark reads, and the code the pane needs).
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', {offline: false, latency: 6000, downloadThroughput: -1, uploadThroughput: -1})
  await page.keyboard.press('Enter')
  await expect(t.field(page, 'title')).toBeVisible({timeout: 30_000})
  await expect(t.field(page, 'title')).toBeFocused()
  await cdp.send('Network.emulateNetworkConditions', {offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1})
})

// Publish by keyboard on the button: the button disables itself while it publishes,
// which dropped focus on the page (Sanity's too). It goes to "…" beside it.
test('J19: Publish by Enter keeps the keyboard in the footer', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name === 'sanity', "ours (Sanity's drops focus on the page)")
  edited = true
  await t.prepare(page.context())
  await page.goto(t.docPath('post', ID))
  await t.settle(page)
  await t.field(page, 'title').click()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End')
  await page.keyboard.type(' kb')
  const publish = page.getByRole('button', {name: 'Publish', exact: true})
  await expect(publish).toBeEnabled({timeout: 10_000})
  await publish.focus()
  await page.keyboard.press('Enter')
  // I6014: the review opens on Enter; confirmed from the keyboard, it hands focus back to the footer.
  if (info.project.name === 'studio') {
    const confirm = page.getByTestId('publish-review-confirm')
    await expect(confirm).toBeEnabled({timeout: 10_000})
    await page.keyboard.press('Tab')
    await expect(confirm).toBeFocused()
    await page.keyboard.press('Enter')
  } else await t.confirmPublish(page)
  await expect.poll(() => t.publishedTitle(ID), BACKEND_POLL).toBe(`${TITLE} kb`)
  await expect(page.getByRole('button', {name: 'Document actions'}).last()).toBeFocused()
})

// @local: the chords are the canvas's (Barkpark), and a broken one shows when pressed.
// The canvas's list chords, as Google Docs and Notion have them: Cmd+Shift+8 a bullet
// list, Cmd+Shift+7 a numbered one (Barkpark #22707; 8 used to do nothing). Ours only:
// Sanity's text editor has neither. The body is put back after.
test('@local D: Cmd+Shift+8 makes a bullet list, Cmd+Shift+7 a numbered one, in the canvas', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name === 'sanity', 'the canvas (Sanity has no list chords)')
  edited = true
  const body = await t.docValue(ID, 'body')
  await t.prepare(page.context())
  try {
    await page.goto(t.docPath('post', ID))
    await t.settle(page)
    const para = page.locator('[id="body"]').getByText(/Body paragraph for post 12/)
    await para.click()
    await expect(page.locator('[id="body"] .ProseMirror')).toBeFocused({timeout: 15_000})
    const list = () => para.evaluate((p) => (p.closest('ul') ? 'ul' : p.closest('ol') ? 'ol' : 'none'))
    await page.keyboard.press('ControlOrMeta+Shift+8')
    await expect.poll(list, {intervals: [50]}).toBe('ul')
    await page.keyboard.press('ControlOrMeta+Shift+7')
    await expect.poll(list, {intervals: [50]}).toBe('ol')
  } finally {
    // The canvas's last change lands first: a restore before it was overwritten by it.
    await closeAndSettle(page)
    await t.restore(ID, {title: TITLE, body})
  }
})

// Sanity's document shortcuts work as soon as a document opens: a click on a list row
// leaves focus on the row, and Ctrl+Alt+I still opens Inspect (task-01675b82e84cce6f).
test('J19: Ctrl+Alt+I right after opening a document from the list', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name !== 'studio', "ours: Sanity moves focus into the document instead")
  await page.goto('/structure/post')
  await t.settle(page)
  await page.getByRole('link', {name: new RegExp(`^${TITLE}`)}).first().click()
  await expect(t.field(page, 'title')).toHaveValue(TITLE)
  await page.keyboard.press('Control+Alt+i')
  await expect(page.getByRole('dialog').filter({hasText: 'Inspecting'})).toContainText(`Inspecting ${TITLE}`)
  // In the URL, as Sanity's (inspect=on): Back after closing opens it again.
  await expect(page).toHaveURL(/,inspect=on/)
  await page.keyboard.press('Escape')
  await expect(page).not.toHaveURL(/inspect=on/)
  await page.goBack()
  await expect(page.getByRole('dialog').filter({hasText: 'Inspecting'})).toBeVisible()
})

// Publish and Delete act only from inside the document pane, as Sanity's: with a list row
// focused, Ctrl+Alt+P published the open document and Ctrl+Alt+D offered to delete it. A
// scratch draft, removed after.
test('J19: Ctrl+Alt+P and Ctrl+Alt+D do nothing from the list; Delete from the pane', async ({page, context}, info) => {
  const t = target(info)
  test.skip(t.name !== 'studio', 'ours (Sanity scouted: neither acts from a list row)')
  const id = `post-scope-${Date.now().toString(36)}`
  await t.draftOnly(id, 'post', {title: 'Scope probe'})
  try {
    await t.prepare(context)
    await page.goto(t.docPath('post', id))
    await t.settle(page)
    await expect(t.field(page, 'title')).toHaveValue('Scope probe')
    const row = t.listItem(page, id).first()
    await row.focus()
    // An absence. A publish by the key opens its review at once (DocumentPane.tsx docShortcut,
    // I6014) and the delete its dialog: neither may come from the list, and any write the page
    // sends from here is seen as it leaves.
    const writes: string[] = []
    page.on('request', (r) => r.method() === 'POST' && r.url().includes('/_serverFn/') && (r.postData() ?? '').includes('mutations') && writes.push(r.postData()!))
    await page.keyboard.press('Control+Alt+KeyP')
    await page.keyboard.press('Control+Alt+KeyD')
    await page.waitForTimeout(500)
    expect(writes, 'no write leaves the page').toEqual([])
    await expect(page.getByRole('dialog').filter({hasText: 'Delete'})).toHaveCount(0)
    await expect(page.getByTestId('publish-review')).toHaveCount(0)
    expect(await t.versions(id)).toEqual({draft: 'Scope probe', published: undefined})
    await t.field(page, 'title').click()
    await page.keyboard.press('Control+Alt+KeyD')
    await expect(page.getByRole('dialog').filter({hasText: 'Delete'})).toBeVisible()
    await page.keyboard.press('Escape')
  } finally {
    await t.deleteDoc(id, 'post')
  }
})

// At 768, as Sanity's: a document opened by its URL has focus on "All fields". Its pane
// starts narrow (the group select shows) and widens as the panes beside it fold; the
// select it first took focus on hides, and focus fell to the page.
test('@local J19: at 768 an opened document has focus on its field groups', async ({page}, info) => {
  const t = target(info)
  await t.prepare(page.context())
  await page.setViewportSize({width: 768, height: 844})
  await page.goto(t.docPath('post', 'post-01'))
  await t.settle(page)
  await expect(page.getByRole('tab', {name: 'All fields'})).toBeFocused({timeout: 15_000})
})

// task-18eb09ae9b59cb76 (keyboard scout): with a list open, a document opened from search by Enter
// put focus on its pane, not its first field; Tab then walked the pane's header first.
test('@local J19: a document opened from search with a list open takes focus in its first field', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name === 'sanity', 'ours: Sanity focuses its field groups instead')
  await page.goto('/structure/post')
  await t.settle(page)
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('post 12')
  await expect(page.getByRole('option').filter({hasText: TITLE}).first()).toBeVisible()
  await page.keyboard.press('Enter')
  await expect.poll(() => decodeURIComponent(new URL(page.url()).pathname)).toBe(`/structure/post;${ID}`)
  await expect(t.field(page, 'title')).toBeFocused()
})

// task-9e4571cd18792ca3: the body's toolbar is one Tab stop (arrows inside), as Sanity's; every
// tool behind the fold groups was its own stop (12 between the body and the next field).
test('@local J19: the body toolbar is one Tab stop; arrows move between its tools', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name === 'sanity', 'ours: the canvas body toolbar')
  await page.goto(`/structure/post;${ID}`)
  await t.settle(page)
  const body = page.locator('[id="body"]')
  await body.focus()
  // The toolbar wakes (its tools enable) once the body holds focus.
  await expect(body.locator('fieldset').first()).toBeEnabled()
  const label = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') || (document.activeElement as HTMLElement | null)?.innerText.trim())
  await page.keyboard.press('Tab')
  const first = await label()
  await page.keyboard.press('ArrowRight')
  await expect.poll(label).toBe('Strong')
  await page.keyboard.press('Home')
  await expect.poll(label).toBe(first)
  // One more Tab leaves the toolbar: Expand editor, then out of the body.
  await page.keyboard.press('Tab')
  await expect.poll(label).toBe('Expand editor')
  await page.keyboard.press('Tab')
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[id="body"]'))).toBe(false)
})
