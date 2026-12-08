import {test} from 'node:test'
import assert from 'node:assert/strict'
import {hasOtherPlace, parseStudioDatasets, reachable, servedPlaces} from './scope-reach.ts'

// B02: the switcher lists only the places this deployment serves. Pensum's case: the studio's
// token is bound to gyldendal-no/production, and the editor's session lists three workspaces.
const home = {workspace: 'gyldendal-no', project: 'default', dataset: 'production'}
const place = (workspace: string, project: string, dataset: string) => ({workspace: {slug: workspace, name: workspace}, project: {slug: project, name: project}, dataset: {slug: dataset, name: dataset}})
const listed = [
  place('gyldendal-no', 'default', 'production'),
  place('gyldendal-no', 'default', 'development'),
  place('default', 'default', 'production'),
  place('default', 'default', 'pensum-dev-test'),
  place('julegaveguide', 'default', 'production'),
]
const slugs = (ps: typeof listed) => ps.map((p) => `${p.workspace.slug}/${p.project.slug}/${p.dataset.slug}`)

test('a dataset-bound studio token: only the studio own place is listed', () => {
  assert.deepEqual(slugs(reachable(listed, servedPlaces(home, undefined, 'production'))), ['gyldendal-no/default/production'])
})

test('an unbound token and no STUDIO_DATASETS: every listed place, as before', () => {
  assert.equal(servedPlaces(home, undefined, null), null)
  assert.deepEqual(reachable(listed, servedPlaces(home, undefined, null)), listed)
})

test('STUDIO_DATASETS adds places: a bare dataset is in the studio own workspace and project', () => {
  const allow = parseStudioDatasets(' development , julegaveguide/default/production', home)
  assert.deepEqual(allow, {
    places: [
      {workspace: 'gyldendal-no', project: 'default', dataset: 'development'},
      {workspace: 'julegaveguide', project: 'default', dataset: 'production'},
    ],
    bad: [],
  })
  assert.deepEqual(slugs(reachable(listed, servedPlaces(home, allow!.places, 'production'))), ['gyldendal-no/default/production', 'gyldendal-no/default/development', 'julegaveguide/default/production'])
})

test('STUDIO_DATASETS pins an unbound studio too', () => {
  const allow = parseStudioDatasets('development', home)!
  assert.deepEqual(slugs(reachable(listed, servedPlaces(home, allow.places, null))), ['gyldendal-no/default/production', 'gyldendal-no/default/development'])
})

test('STUDIO_DATASETS: blank is unset; an entry that is not a slug path is left out and named', () => {
  assert.equal(parseStudioDatasets(undefined, home), undefined)
  assert.equal(parseStudioDatasets(' , ', home), undefined)
  assert.deepEqual(parseStudioDatasets('Prod,a/b,../x,ok', home), {places: [{...home, dataset: 'ok'}], bad: ['Prod', 'a/b', '../x']})
})

test('the current place alone is no list', () => {
  assert.equal(hasOtherPlace([place('gyldendal-no', 'default', 'production')], home), false)
  assert.equal(hasOtherPlace([], home), false)
  assert.equal(hasOtherPlace(listed.slice(0, 2), home), true)
  // Somewhere else than the studio's own place, the one row there is still a way back.
  assert.equal(hasOtherPlace([place('gyldendal-no', 'default', 'production')], {...home, dataset: 'development'}), true)
})
