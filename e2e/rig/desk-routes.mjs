// The Phoenix desk (project `desk`) makes no /_serverFn/ request. Its reference search is a
// GET to …/v1/data/search/<dataset> (bp-reference-picker.js), its saves and creates go over the
// LiveView socket. A spec that holds '**/_serverFn/**' to keep a reference search in flight
// (refs.spec.ts J08: "Searching…" while the answer is out) holds the desk's own search instead:
// the request that step waits on, still in flight for as long as it is held. The spec is run
// as it is; only the desk's pages translate the pattern (rig/test.ts).
//
// Nothing else is translated. A socket message cannot be routed, so a hold that waits for a
// save or a create (a POST) still waits in vain on the desk, as before.

export const SERVER_FN = '**/_serverFn/**'

/** The desk's reference search: GET …/v1/data/search/<dataset>, not its /suggestions. */
export const deskSearch = (url) => /\/v1\/data\/search\/[^/]+$/.test(url.pathname)

/** A desk page's route and unroute read SERVER_FN as deskSearch (one function, so unroute finds it). */
export function deskRoutes(page) {
  const route = page.route.bind(page)
  const unroute = page.unroute.bind(page)
  const alias = (url) => (url === SERVER_FN ? deskSearch : url)
  page.route = (url, ...rest) => route(alias(url), ...rest)
  page.unroute = (url, ...rest) => unroute(alias(url), ...rest)
}
