import {useEffect, useState} from 'react'
import {useQueries, type QueryClient} from '@tanstack/react-query'
import {createServerFn} from '@tanstack/react-start'
import {bpFetch, dataset} from '../server/barkpark'
import type {Doc, Schema} from './data'
import type {Problem} from './validation'
import type {T} from './i18n'
import {getPath} from './paths'
import {bulkSlugAsks, slugFieldsOf, slugInQueries, slugQueries, slugText, takenAmong, takenByOther, type SlugField} from './slug-shape'

// J28, Sanity's slug rule: a slug another document of the same type already has is an
// error ("Slug is already in use"), so a duplicate shows its copied slug as taken. Asked
// of Barkpark (drafts and published, `perspective=raw`) a moment after the typing stops.
// A query Barkpark refuses is "can't tell" (null), never "free": the form says nothing then,
// and a publish is held (task-eee5e04cf67a1b23). A slug inside an object (`seo.slug`) is
// asked by its dotted path, and its problem sits on that path, so the field shows it.

const slugsIn = (doc: Doc, schema: Schema | undefined) => slugFieldsOf(schema?.fields ?? []).filter((f) => slugText(getPath(doc, f.path)))
const named = (f: SlugField) => [...f.parents, f.title].join(' / ')

const fetchTaken = createServerFn({method: 'GET'})
  .validator((d: {type: string; field: string; value: string; id: string; fresh?: boolean}) => d)
  .handler(async ({data}) => {
    const answers = await Promise.all(slugQueries(data.field, data.value).map((q) => bpFetch(`/v1/data/query/${dataset()}/${encodeURIComponent(data.type)}?${q}`, {}, undefined, {fresh: data.fresh})))
    if (answers.some((res) => !res.ok)) return null // can't tell: no mark in the form, and a publish is held
    const found = await Promise.all(answers.map(async (res) => ((await res.json()) as {result?: {documents?: {_publishedId?: string; _id: string}[]}}).result?.documents ?? []))
    return takenByOther(found.flat(), data.id)
  })

/** The slug fields whose value another document of this type has, as errors. */
export function useSlugInUse(doc: Doc | null | undefined, schema: Schema | undefined, enabled: boolean, t: T): Problem[] {
  const fields = enabled && doc ? slugsIn(doc, schema) : []
  const now = fields.map((f) => slugText(getPath(doc, f.path))).join('\n')
  // Settled values only: no request per keystroke.
  const [settled, setSettled] = useState(now)
  useEffect(() => {
    const id = setTimeout(() => setSettled(now), 400)
    return () => clearTimeout(id)
  }, [now])
  const values = settled.split('\n')
  const taken = useQueries({
    queries: fields.map((f, i) => ({
      queryKey: ['slug-in-use', doc!._type, f.path, values[i] ?? '', doc!._publishedId],
      queryFn: () => fetchTaken({data: {type: doc!._type, field: f.path, value: values[i] ?? '', id: doc!._publishedId}}),
      enabled: !!values[i] && values[i] === slugText(getPath(doc, f.path)),
      staleTime: 10_000,
    })),
  })
  return fields.flatMap((f, i) =>
    taken[i]?.data && values[i] === slugText(getPath(doc, f.path))
      ? [{path: f.path, title: f.title, message: t('Slug is already in use'), level: 'error' as const, ...(f.parents.length ? {parents: f.parents} : {}), group: f.group}]
      : [],
  )
}

/**
 * Before a publish, Sanity's way: the slug fields another document of this type has, asked
 * fresh. The form's answer is kept 10 s, and someone may have taken the slug since; a
 * publish inside that window made a duplicate. Each answer goes to the form too (the mark).
 * `unknown`: the fields with a refused or failed query; a publish waits.
 */
export async function slugsTakenNow(qc: QueryClient, doc: Doc, schema: Schema | undefined): Promise<{taken: string[]; unknown: string[]}> {
  const answers = await Promise.all(
    slugsIn(doc, schema).map(async (f) => {
      const value = slugText(getPath(doc, f.path))
      const yes = await fetchTaken({data: {type: doc._type, field: f.path, value, id: doc._publishedId, fresh: true}})
        .catch(() => null)
      qc.setQueryData(['slug-in-use', doc._type, f.path, value, doc._publishedId], yes)
      return [named(f), yes] as const
    }),
  )
  return {taken: answers.flatMap(([title, yes]) => (yes ? [title] : [])), unknown: answers.flatMap(([title, yes]) => (yes === null ? [title] : []))}
}

const fetchTakenAmong = createServerFn({method: 'POST'})
  .validator((d: {type: string; field: string; picked: {id: string; value: string}[]}) => d)
  .handler(async ({data}) => {
    const found: Record<string, unknown>[] = []
    // One after another: a few reads, never a burst.
    for (const q of slugInQueries(data.field, data.picked.map((p) => p.value))) {
      const res = await bpFetch(`/v1/data/query/${dataset()}/${encodeURIComponent(data.type)}?${q}`, {}, undefined, {fresh: true})
      if (!res.ok) return null // can't tell: never "none taken" (slugsTakenAmong rejects)
      found.push(...(((await res.json()) as {result?: {documents?: Record<string, unknown>[]}}).result?.documents ?? []))
    }
    return [...takenAmong(found as {_id: string}[], data.field, data.picked)]
  })

/** A bulk publish's check, every picked doc at once (bulkSlugAsks): doc id → the slug fields taken. Rejects when Barkpark can't tell. */
export async function slugsTakenAmong(qc: QueryClient, docs: Doc[], schemaOf: (type: string) => Schema | undefined): Promise<Map<string, string[]>> {
  const slugFields = (type: string) => slugFieldsOf(schemaOf(type)?.fields ?? [])
  const out = new Map<string, string[]>()
  for (const ask of bulkSlugAsks(docs, (type) => slugFields(type).map((f) => f.path))) {
    const answer = await fetchTakenAmong({data: ask})
    if (!answer) throw new Error('slug query refused')
    const taken = new Set(answer)
    const found = slugFields(ask.type).find((f) => f.path === ask.field)
    const title = found ? named(found) : ask.field
    for (const p of ask.picked) {
      qc.setQueryData(['slug-in-use', ask.type, ask.field, p.value, p.id], taken.has(p.id))
      if (taken.has(p.id)) out.set(p.id, [...(out.get(p.id) ?? []), title])
    }
  }
  return out
}
