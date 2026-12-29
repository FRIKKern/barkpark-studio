import {expect, test} from '../rig/test'
import {bpBase, bpDataset, bpMutate, bpRemove, closeAndSettle, signInIfAsked, target} from '../rig/targets'
import {schemaHasDesk} from '../rig/schema'

// Deleting a translated document that an ordinary page also refers to (#1880): Barkpark refuses,
// and the two languages still know each other. The link between them was taken out first, for a
// second delete that the page stopped just the same.
const RUN = Date.now().toString(36)
const ID = `e2e-kept-group-${RUN}`
const PAGE = `e2e-refers-${RUN}`
const TITLE = 'A volume in two languages'
let made: string | undefined

/** The documents in the groups that name `ID`, read as the studio reads them (lib/translations.ts). */
const group = async (): Promise<string[]> => {
  const qs = new URLSearchParams({query: '*[_type == $type && $id in translations[].value._ref]', perspective: 'published', $type: '"translation.metadata"', $id: JSON.stringify(ID)})
  const res = await fetch(`${bpBase()}/v2025-02-19/data/query/${bpDataset()}?${qs}`, {headers: {authorization: `Bearer ${process.env.BARKPARK_TOKEN}`}})
  if (!res.ok) throw new Error(`reading the translation group → ${res.status}`)
  const metas = ((await res.json()) as {result: {translations?: {value?: {_ref?: string}}[]}[]}).result
  return metas.flatMap((m) => (m.translations ?? []).map((x) => x.value?._ref ?? '')).sort()
}

test.afterEach(async ({page}, info) => {
  if (info.project.name === 'sanity') return
  await closeAndSettle(page)
  // The page first: it is what holds the volume.
  await bpRemove(PAGE, 'post')
  await bpMutate([{delete: {id: `translations-${ID}`, type: 'translation.metadata', ifExists: true}}]).catch(() => {}) // as translations.spec: a type with no schema
  if (made) await bpRemove(made, 'volume')
  await bpRemove(ID, 'volume')
})

test('@local delete a translated document a page refers to: refused, and the translation is still linked', async ({page}, info) => {
  const t = target(info)
  test.skip(t.name === 'sanity', 'ours: the plugin is not installed in the reference')
  expect(await schemaHasDesk('volume', 'translations'), 'the dataset has translated volumes (seed with --schemas)').toBe(true)
  await bpMutate([{createOrReplace: {_id: ID, _type: 'volume', title: TITLE, language: 'nb'}, publish: true}])
  await page.goto(t.docPath('volume', ID))
  await signInIfAsked(page)
  await t.settle(page)

  // The English translation, made from the menu.
  const source = t.pane(page, 2)
  const menuButton = source.getByRole('button', {name: 'Translations'})
  await menuButton.click()
  await page.getByRole('menuitem', {name: 'Create new English translation'}).click()
  await expect(t.pane(page, 3).getByTestId('language-badge')).toHaveText('en')
  made = decodeURIComponent(new URL(page.url()).pathname).split(';').pop()!.split(',')[0]!
  const both = [ID, made].sort()
  await expect.poll(group, {message: 'the two are linked', timeout: 10_000}).toEqual(both)

  // An ordinary page refers to the Norwegian one. Asked from outside, Barkpark refuses to delete
  // it and names that page: the state this test is about.
  await bpMutate([{createOrReplace: {_id: PAGE, _type: 'post', title: 'A page about the volume', slug: {_type: 'slug', current: PAGE}, related: {_type: 'reference', _ref: ID}}, publish: true}])
  const refusal = await bpMutate([{delete: {id: ID, type: 'volume'}}]).then(() => 'deleted', (e: Error) => e.message)
  expect(refusal).toContain('document_referenced')
  expect(refusal, 'the page is named').toContain(PAGE)
  expect(await group(), 'asking changed nothing').toEqual(both)

  // The same from the document menu.
  await page.goto(t.docPath('volume', ID))
  await t.settle(page)
  await source.getByRole('button', {name: 'Open document actions'}).click()
  await page.getByRole('menuitem', {name: 'Delete'}).click()
  const dialog = page.getByRole('dialog', {name: 'Delete document?'})
  await dialog.getByRole('button', {name: /^Delete (anyway|document)$/}).click()
  await expect(dialog.getByRole('alert').filter({hasText: 'This document is still referenced.'})).toBeVisible()

  // Without the fix the link is gone by the time the refusal shows: no group names the document.
  expect(await group(), 'both are still in the group').toEqual(both)
  await dialog.getByRole('button', {name: 'Cancel'}).click()
  await expect(dialog).toHaveCount(0)
  await expect(t.field(page, 'title')).toHaveValue(TITLE)
  await menuButton.click()
  await expect(page.getByRole('menuitem', {name: 'Open English translation'})).toBeVisible()
  await expect(page.getByRole('menuitem', {name: 'Create new English translation'})).toHaveCount(0)
})
