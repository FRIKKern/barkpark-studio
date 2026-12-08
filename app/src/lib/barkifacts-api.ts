import {queryOptions, useQuery} from '@tanstack/react-query'
import {useRouter} from '@tanstack/react-router'
import {createServerFn} from '@tanstack/react-start'
import {barkifactsEnabled} from '../server/barkifacts'
import {parseScope, scopedPath, type Scope} from './scope'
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

// Carry the page scope in the API URL so the proxy sees it even without a Referer.
const base = '/api/barkifacts'
function fetchBarkifact(path: string, init?: RequestInit) {
  const at = typeof window === 'undefined' ? undefined : parseScope(window.location.pathname).scope
  return fetch(at ? scopedPath(at, path) : path, init)
}

export const barkifacts = {
  ...createBarkifactsClient(fetchBarkifact, base),
  async snapshot(id: string, rev: string): Promise<BarkifactSnapshot | null> {
    const res = await fetchBarkifact(`${base}/${encodeURIComponent(id)}/versions/${encodeURIComponent(rev)}`)
    if (res.status === 404) return null
    if (!res.ok) throw new BarkifactError('Could not load the revision', res.status)
    return (await res.json()) as BarkifactSnapshot
  },
}

export function useBarkifactsEnabled() {
  const at = useRouter().options.context?.scope.current
  return useQuery(barkifactsAvailability(at)).data === true
}
