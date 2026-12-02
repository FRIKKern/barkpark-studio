import {createFileRoute} from '@tanstack/react-router'
import {dataset, proxy, requestToken} from '../../server/barkpark'
import {expectEcho, mutatedIds} from '../../server/listen'

/** The body's mutations, or null when it is not JSON shaped {mutations: [...]}. */
const mutationsOf = (body: string): unknown[] | null => {
  try {
    const mutations = (JSON.parse(body) as {mutations?: unknown} | null)?.mutations
    return Array.isArray(mutations) ? mutations : null
  } catch {
    return null
  }
}

export const Route = createFileRoute('/api/mutate')({
  server: {
    handlers: {
      POST: async ({request}) => {
        const body = await request.text()
        // Checked before the write: a bad body used to land, then throw in the echo and answer 500.
        const mutations = mutationsOf(body)
        if (!mutations) return Response.json({error: {message: 'Body must be JSON shaped {mutations: [...]}'}}, {status: 400})
        const res = await proxy(`/v1/data/mutate/${dataset()}`, {method: 'POST', headers: {'content-type': 'application/json'}, body})
        if (res.ok) expectEcho(requestToken(), mutatedIds(mutations))
        return res
      },
    },
  },
})
