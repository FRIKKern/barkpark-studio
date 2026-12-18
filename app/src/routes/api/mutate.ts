import {createFileRoute} from '@tanstack/react-router'
import {dataset, proxy, requestToken} from '../../server/barkpark'
import {expectEcho, mutatedIds} from '../../server/listen'
import {writeFaultFor, writeRefusal} from '../../server/write-faults'
import {publishRefusal} from '../../lib/kept-publish'

/** The mutation list of a {mutations: [...]} body, or null for anything else. */
const mutationsOf = (body: string): unknown[] | null => {
  try {
    const parsed: unknown = JSON.parse(body)
    const mutations = (parsed as {mutations?: unknown} | null)?.mutations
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
        // Check before the write: a bad body found after it would 500 a write that landed.
        const mutations = mutationsOf(body)
        if (!mutations) return new Response('body must be {"mutations": [...]}', {status: 400})
        // I6014: a publish without its confirmed review never goes through (428), whatever Barkpark
        // stands behind this route; nor does a direct publish (createOrReplace with publish: true).
        // Only a kept type's atomic create + publish may (lib/kept-publish.ts), never an editor's
        // document: an older Barkpark would publish the draft unreviewed.
        const unreviewed = publishRefusal(mutations)
        if (unreviewed) return Response.json(unreviewed.body, {status: unreviewed.status})
        const ids = mutatedIds(mutations)
        const fault = writeFaultFor(ids, {draftFirst: true})
        const refusal = writeRefusal(fault)
        if (refusal) return Response.json(refusal.body, {status: refusal.status})
        if (fault?.kind === 'hang') await new Promise((go) => setTimeout(go, fault.ms ?? 0))
        const res = await proxy(`/v1/data/mutate/${dataset()}`, {method: 'POST', headers: {'content-type': 'application/json'}, body})
        if (res.ok) expectEcho(requestToken(), ids)
        return res
      },
    },
  },
})
