// B02: which places this studio deployment can serve, so the switcher lists only those.
// The desk tree, the people pickers and the sign-in screen read with the studio's own token
// (BARKPARK_TOKEN). A token bound to one dataset (Barkpark #22393) reads nothing outside it,
// so a switch to another dataset lands on a studio that cannot work there and signs the
// editor out. Pure, so the rule has a fast test (scope-reach.test.ts).
import type {Scope} from './scope.ts'

const NAME = /^[a-z0-9][a-z0-9_-]*$/

/**
 * STUDIO_DATASETS: the places this deployment also serves besides its own. Comma-separated;
 * `dataset` is a dataset in BARKPARK_WORKSPACE / BARKPARK_PROJECT, `workspace/project/dataset`
 * one anywhere. Unset or blank: undefined. An entry that is not a slug path is left out and
 * named in `bad`.
 */
export function parseStudioDatasets(raw: string | undefined, home: Scope): {places: Scope[]; bad: string[]} | undefined {
  const entries = (raw ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!entries.length) return undefined
  const places: Scope[] = []
  const bad: string[] = []
  for (const e of entries) {
    const parts = e.split('/')
    if (!parts.every((p) => NAME.test(p))) bad.push(e)
    else if (parts.length === 1) places.push({...home, dataset: parts[0]!})
    else if (parts.length === 3) places.push({workspace: parts[0]!, project: parts[1]!, dataset: parts[2]!})
    else bad.push(e)
  }
  return {places, bad}
}

/**
 * The places the switcher may list, or null for every place the editor's token lists (an
 * unpinned or self-hosted studio, where switching works). Pinned when STUDIO_DATASETS is set
 * or the studio's token is bound to a dataset: then its own place and the allow-list's.
 */
export function servedPlaces(home: Scope, allow: Scope[] | undefined, studioBoundDataset: string | null): Scope[] | null {
  if (!allow && !studioBoundDataset) return null
  return [home, ...(allow ?? [])]
}

type Slugged = {workspace: {slug: string}; project: {slug: string}; dataset: {slug: string}}
const key = (s: Scope) => `${s.workspace}/${s.project}/${s.dataset}`

/** The places in `places` the deployment serves (`served` null: all of them), in their order. */
export function reachable<P extends Slugged>(places: P[], served: Scope[] | null): P[] {
  if (!served) return places
  const ok = new Set(served.map(key))
  return places.filter((p) => ok.has(key({workspace: p.workspace.slug, project: p.project.slug, dataset: p.dataset.slug})))
}

/** Whether the switcher has anywhere else to go: a list of the current place alone is no list. */
export const hasOtherPlace = (places: Slugged[], here: Scope) =>
  places.some((p) => key({workspace: p.workspace.slug, project: p.project.slug, dataset: p.dataset.slug}) !== key(here))
