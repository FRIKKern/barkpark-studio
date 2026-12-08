import {queryOptions, useQuery} from '@tanstack/react-query'
import {useRouter} from '@tanstack/react-router'
import {createServerFn} from '@tanstack/react-start'
import {barkifactsEnabled} from '../server/barkifacts'
import type {Scope} from './scope'
import {BarkifactError, createBarkifactsClient, type BarkifactSnapshot} from './barkifacts'

const readAvailability = createServerFn({method: 'GET'})
  .validator((data: Scope | undefined) => {
    if (data && ![data.workspace, data.project, data.dataset].every((name) => typeof name === 'string' && /^[a-z0-9][a-z0-9_-]*$/.test(name)))
      throw new Error('Invalid workspace scope')
    return data
  })
  .handler(({data}) => barkifactsEnabled(data))

export function barkifactsAvailability(at?: Scope) {
  return queryOptions({
    queryKey: ['barkifacts-availability', at],
    queryFn: () => readAvailability({data: at}).catch(() => false),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  })
}

// Studio's proxy uses the scope in the page URL and holds the Barkpark bearer on the server.
const base = '/api/barkifacts'
export const barkifacts = {
  ...createBarkifactsClient(fetch, base),
  async snapshot(id: string, rev: string): Promise<BarkifactSnapshot | null> {
    const res = await fetch(`${base}/${encodeURIComponent(id)}/versions/${encodeURIComponent(rev)}`)
    if (res.status === 404) return null
    if (!res.ok) throw new BarkifactError('Could not load the revision', res.status)
    return (await res.json()) as BarkifactSnapshot
  },
}

export function useBarkifactsEnabled() {
  const at = useRouter().options.context?.scope.current
  return useQuery(barkifactsAvailability(at)).data === true
}
