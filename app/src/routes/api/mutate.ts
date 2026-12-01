import {createFileRoute} from '@tanstack/react-router'
import {dataset, proxy, requestToken} from '../../server/barkpark'
import {expectEcho, mutatedIds} from '../../server/listen'

// The body is checked before the write: a body that is not {mutations: [...]} would land
// in Barkpark and then make the echo below throw, so the unload beacon's write got a 500.
const mutationsOf = (body: string): unknown[] | undefined => {
  try {
    const m = (JSON.parse(body) as {mutations?: unknown} | null)?.mutations
    return Array.isArray(m) ? m : undefined
  } catch {
    return undefined
  }
}

export const Route = createFileRoute('/api/mutate')({
  server: {
    handlers: {
      POST: async ({request}) => {
        const body = await request.text()
        const mutations = mutationsOf(body)
        if (!mutations) return new Response('body must be {mutations: [...]}', {status: 400})
        const res = await proxy(`/v1/data/mutate/${dataset()}`, {method: 'POST', headers: {'content-type': 'application/json'}, body})
        if (res.ok) expectEcho(requestToken(), mutatedIds(mutations))
        return res
      },
    },
  },
})
