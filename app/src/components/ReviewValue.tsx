import {useQuery} from '@tanstack/react-query'
import {useEffect, useReducer, useRef, type ReactNode} from 'react'
import {readDocNow, refTypesOf, schemaOf, schemasQuery, type Doc, type Field, type Schema} from '../lib/data'
import {docListPreview} from '../lib/doc-preview'
import {readFileInfo} from '../lib/file-info'
import {useT} from '../lib/i18n'
import {assetUrl} from '../lib/image'
import {loadRefs, textRefs} from '../lib/preview'
import {reviewRows, type PublishReview} from '../lib/publish-review'
import {slotWords, tellApart, waiting, type FileName, type Target, type Words} from '../lib/review-words'

// The values of Publish's review (PublishReviewDialog) as an editor reads them. The words, and the rule
// that two different values never read the same, are lib/review-words.ts.

/** A read that has not answered by now is told as one that failed: it must not hold the publish for ever. */
export const READ_LIMIT_MS = 10_000
const AT_ONCE = 6

type Known = {of: string; targets: Map<string, Target>; files: Map<string, FileName>; todo: (() => Promise<void>)[]; running: number}

const inTime = <R,>(read: Promise<R>): Promise<R> => {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([read, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error('no answer')), READ_LIMIT_MS)))]).finally(() => clearTimeout(timer))
}

/** A reference's target, and the documents its title reads through, all read now. */
async function readTarget(types: string[], id: string, schemas: Schema[]): Promise<Target> {
  let doc: Doc | null
  try {
    doc = await inTime(readDocNow(types, id))
  } catch (err) {
    return {state: /→ 40[13]\b/.test((err as Error).message) ? 'refused' : 'failed'}
  }
  if (!doc) return {state: 'missing'}
  const through = new Map<string, unknown>()
  const deref = (ref: string) => through.get(ref)
  const spec = docListPreview(schemaOf(schemas, doc._type))?.title
  // One this editor may not read, or that fails, leaves the title without it.
  await loadRefs(() => textRefs(spec, doc, deref), (ref) => through.has(ref), (refs) => Promise.all(refs.map(async (ref) => void through.set(ref, await inTime(readDocNow([], ref)).catch(() => null)))))
  return {state: 'found', doc, deref}
}

export type ReviewWords = {before: Words; after: Words}

/**
 * Every field of `reviews` in words, both versions. Titles and file names are read for these reviews
 * alone, never taken from what the browser read before: until Barkpark has answered, a value says
 * "Loading…" and `waiting` is true. A new review (after a refusal) starts with nothing known.
 */
export function useReviewWords(reviews: PublishReview[], fieldAt: (type: string, path: string) => Field | undefined): {of: (review: PublishReview, path: string) => ReviewWords; waiting: boolean} {
  const t = useT()
  const [, draw] = useReducer((n: number) => n + 1, 0)
  const {data: schemas, isError} = useQuery(schemasQuery)
  const live = useRef(true)
  const store = useRef<Known>(null)
  const of = reviews.map((r) => r.review).join('\n')
  if (store.current?.of !== of) store.current = {of, targets: new Map(), files: new Map(), todo: [], running: 0}
  const known = store.current!
  const ready = schemas ?? (isError ? [] : undefined)
  const ask = <V,>(map: Map<string, V>, key: string, loading: V, read: () => Promise<V>): V => {
    const have = map.get(key)
    if (have) return have
    if (ready) {
      map.set(key, loading)
      known.todo.push(async () => void map.set(key, await read()))
    }
    return loading
  }
  const all = new Map<PublishReview, Map<string, ReviewWords>>()
  for (const review of reviews) {
    const words = new Map<string, ReviewWords>()
    all.set(review, words)
    for (const row of reviewRows(review)) {
      const field = fieldAt(review.type, row.path)
      const c = {
        t,
        schemas: ready ?? [],
        target: (id: string, field: Field | undefined) => ask<Target>(known.targets, JSON.stringify([id, refTypesOf(field)]), {state: 'loading'}, () => readTarget(refTypesOf(field), id, ready ?? [])),
        file: (ref: string) => ask<FileName>(known.files, ref, {state: 'loading'}, () => inTime(readFileInfo(ref)).then((f) => ({state: 'read', name: f.name || null}), () => ({state: 'read', name: null}))),
      }
      const pair = {before: slotWords(row.change?.before ?? row.after, field, c), after: slotWords(row.after, field, c)}
      tellApart(pair.before, pair.after)
      words.set(row.path, pair)
    }
  }
  useEffect(() => {
    live.current = true
    return () => void (live.current = false)
  }, [])
  useEffect(() => {
    while (known.running < AT_ONCE && known.todo.length) {
      const next = known.todo.shift()!
      known.running++
      void next().finally(() => {
        known.running--
        if (live.current && store.current === known) draw()
      })
    }
  })
  return {
    of: (review, path) => all.get(review)!.get(path)!,
    waiting: [...all.values()].some((words) => [...words.values()].some((w) => waiting(w.before) || waiting(w.after))),
  }
}

/** One version of a field, drawn. */
export function ReviewValue({words: w}: {words: Words}): ReactNode {
  const more = w.more ? <> ({w.more})</> : null
  if (w.kind === 'text') return w.muted ? <span className="muted">{w.text}{more}</span> : <>{w.text}{more}</>
  if (w.kind === 'list')
    return (
      <>
        <ul className="publish-review-value">
          {w.items.map((item, i) => (
            <li key={i}>
              {item.head && <strong>{item.head}</strong>}
              <ReviewValue words={item.words} />
            </li>
          ))}
        </ul>
        {more}
      </>
    )
  if (w.kind === 'rows')
    return (
      <>
        <dl className="publish-review-value">
          {w.rows.map((row) => (
            <div key={row.key}>
              <dt>{row.name}</dt>
              <dd>
                <ReviewValue words={row.words} />
              </dd>
            </div>
          ))}
        </dl>
        {more}
      </>
    )
  return <AssetValue asset={w} more={more} />
}

/** An image or a file: the picture (images only) and its file name, then its other fields (alt text, crop). */
function AssetValue({asset, more}: {asset: Extract<Words, {kind: 'asset'}>; more: ReactNode}) {
  const t = useT()
  return (
    <>
      <span className="review-img">
        {!asset.isFile && <img src={`${assetUrl(asset.id)}?size=thumb`} alt={asset.alt ?? t('Image')} />}
        {asset.name}
        {more}
      </span>
      {asset.rest && <ReviewValue words={asset.rest} />}
    </>
  )
}
