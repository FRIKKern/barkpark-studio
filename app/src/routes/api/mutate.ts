import {createFileRoute} from '@tanstack/react-router'
import {dataset, proxy, requestToken} from '../../server/barkpark'
import {expectEcho, mutatedIds} from '../../server/listen'

/** The beacon's body as {mutations: [...]}, or null: checked before anything is written. */
function mutationsOf(body: string): unknown[] | null {
  try {
    const parsed = JSON.parse(body) as {mutations?: unknown} | null
    return Array.isArray(parsed?.mutations) ? parsed.mutations : null
  } catch {
    return null
  }
}

export const Route = createFileRoute('/api/mutate')({
  server: {
    handlers: {
      POST: async ({request}) => {
        const body = await request.text()
        const mutations = mutationsOf(body)
        if (!mutations) return Response.json({error: 'body must be {"mutations": [...]}'}, {status: 400})
        const res = await proxy(`/v1/data/mutate/${dataset()}`, {method: 'POST', headers: {'content-type': 'application/json'}, body})
        if (res.ok) expectEcho(requestToken(), mutatedIds(mutations))
        return res
      },
    },
  },
})
