import {queryOptions, useQuery} from '@tanstack/react-query'
import {createServerFn} from '@tanstack/react-start'
import {bpFetch, dataset} from '../server/barkpark'
import {schemasQuery, type Schema} from '../lib/data'
import {useT} from '../lib/i18n'
import {Sync} from '../components/icons'

// J65's custom tool, the same as the reference Studio's: documents per type,
// published and drafts. Barkpark counts with `count=true`; drafts are what the
// raw perspective holds beyond the published copies.

type Row = {type: string; published: number; drafts: number}

const total = async (type: string, perspective: 'published' | 'raw') => {
  const res = await bpFetch(`/v1/data/query/${dataset()}/${encodeURIComponent(type)}?limit=1&count=true&perspective=${perspective}`)
  if (!res.ok) throw new Error(`Barkpark count ${type} → ${res.status}`)
  return ((await res.json()) as {result: {total?: number}}).result.total ?? 0
}

const fetchStats = createServerFn({method: 'GET'})
  .validator((types: string[]) => types)
  .handler(async ({data}) => {
    const rows = await Promise.all(data.map(async (type) => {
      const [published, raw] = await Promise.all([total(type, 'published'), total(type, 'raw')])
      return {type, published, drafts: Math.max(0, raw - published)}
    }))
    return rows.filter((r) => r.published + r.drafts > 0).sort((a, b) => a.type.localeCompare(b.type))
  })

const statsQuery = (types: string[]) => queryOptions({queryKey: ['stats', types], queryFn: () => fetchStats({data: types}) as Promise<Row[]>})

export function StatsTool() {
  const t = useT()
  const {data: schemas} = useQuery(schemasQuery)
  const {data: rows, error, refetch} = useQuery({...statsQuery((schemas ?? []).map((s: Schema) => s.name)), enabled: !!schemas})
  return (
    <main className="tool-page">
      <h1>{t('Stats')}</h1>
      {error ? (
        // A plain sentence and Retry; the raw thrown text only in dev, as the pane error cards do.
        <div className="pane-error" role="alert">
          <h3>{t('Could not count the documents')}</h3>
          {import.meta.env.DEV && (
            <p>
              {t('Error:')} <code>{error.message}</code>
            </p>
          )}
          <div className="error-actions">
            <button type="button" className="btn btn-primary" onClick={() => void refetch()}>
              <Sync /> {t('Retry')}
            </button>
          </div>
        </div>
      ) : !rows ? (
        <p>{t('Loading…')}</p>
      ) : (
        <table className="stats">
          <thead>
            <tr>
              <th>{t('Type')}</th>
              <th>{t('Published')}</th>
              <th>{t('Drafts')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.type}>
                <td>{r.type}</td>
                <td>{r.published}</td>
                <td>{r.drafts}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  )
}
