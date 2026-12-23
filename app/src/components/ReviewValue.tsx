import {useQuery, useQueryClient} from '@tanstack/react-query'
import {useEffect, useReducer, useRef, type ReactNode} from 'react'
import {readDocNow, refTypesOf, schemaOf, schemasQuery, type Doc, type Field, type Schema} from '../lib/data'
import {codelistQuery} from '../lib/codelists'
import {docListPreview} from '../lib/doc-preview'
import {readFileInfo} from '../lib/file-info'
import {useT} from '../lib/i18n'
import {assetUrl} from '../lib/image'
import {loadRefs, textRefs} from '../lib/preview'
import {reviewRows, type PublishReview} from '../lib/publish-review'
import {listDifference, shortOf, type Difference as Diff, type Entry} from '../lib/review-lists'
import {alsoChanged, slotWords, waiting, type Also, type Codes, type FileName, type Target, type Words, type WordsContext} from '../lib/review-words'

// The values of Publish's review (PublishReviewDialog) as an editor reads them. The words, and what
// they leave out, are lib/review-words.ts.

/** What has not answered this long after the review came is told as failed: a read must not hold the publish. */
export const READ_LIMIT_MS = 10_000
const AT_ONCE = 6

type Known = {of: string; over: boolean; targets: Map<string, Target>; files: Map<string, FileName>; codes: Map<string, Codes>; todo: (() => Promise<void>)[]; running: number}

/** A reference's target, and the documents its title reads through, all read now. */
async function readTarget(types: string[], id: string, schemas: Schema[]): Promise<Target> {
  let doc: Doc | null
  try {
    doc = await readDocNow(types, id)
  } catch (err) {
    return {state: /→ 40[13]\b/.test((err as Error).message) ? 'refused' : 'failed'}
  }
  if (!doc) return {state: 'missing'}
  const through = new Map<string, unknown>()
  const deref = (ref: string) => through.get(ref)
  const spec = docListPreview(schemaOf(schemas, doc._type))?.title
  // One this editor may not read, or that fails, leaves the title without it.
  await loadRefs(() => textRefs(spec, doc, deref), (ref) => through.has(ref), (refs) => Promise.all(refs.map(async (ref) => void through.set(ref, await readDocNow([], ref).catch(() => null)))))
  return {state: 'found', doc, draft: [doc, ...through.values()].some((d) => !!(d as Doc | null)?._draft), deref}
}

/** `diff`: a changed list item by item, in place of the two versions side by side. */
export type ReviewWords = {before: Words; after: Words; also: Also[]; diff?: Diff}

/**
 * Every field of `reviews` in words, both versions, and what changed that the words do not show. Titles
 * and file names are read for these reviews alone, never taken from what the browser read before: until
 * Barkpark has answered, a value says "Loading…" and `waiting` is true, for at most READ_LIMIT_MS from
 * when the review came. A new review (after a refusal) starts with nothing known. `label`: a field's title.
 */
export function useReviewWords(reviews: PublishReview[], fieldAt: (type: string, path: string) => Field | undefined, label: (type: string, path: string) => string): {of: (review: PublishReview, path: string) => ReviewWords; waiting: boolean} {
  const t = useT()
  const client = useQueryClient()
  const [, draw] = useReducer((n: number) => n + 1, 0)
  const {data: schemas, isError} = useQuery(schemasQuery)
  const live = useRef(true)
  const store = useRef<Known>(null)
  const of = reviews.map((r) => r.review).join('\n')
  if (store.current?.of !== of) store.current = {of, over: false, targets: new Map(), files: new Map(), codes: new Map(), todo: [], running: 0}
  const known = store.current!
  // Without the content model a value is read as it is stored, but only once that is certain.
  const ready = schemas ?? (isError || known.over ? [] : undefined)
  const ask = <V extends {state: string}>(map: Map<string, V>, key: string, late: V, read: () => Promise<V>): V => {
    const have = map.get(key)
    if (have && (have.state !== 'loading' || !known.over)) return have
    if (known.over) return late
    const loading = {state: 'loading'} as V
    if (ready) {
      map.set(key, loading)
      known.todo.push(async () => {
        const answer = await read()
        if (!known.over) map.set(key, answer)
      })
    }
    return loading
  }
  const all = new Map<PublishReview, Map<string, ReviewWords>>()
  for (const review of reviews) {
    const words = new Map<string, ReviewWords>()
    all.set(review, words)
    const c: WordsContext = {
      t,
      schemas: ready ?? [],
      target: (id, field) => ask<Target>(known.targets, JSON.stringify([id, refTypesOf(field)]), {state: 'failed'}, () => readTarget(refTypesOf(field), id, ready ?? [])),
      file: (ref) => ask<FileName>(known.files, ref, {state: 'read', name: null}, () => readFileInfo(ref).then((f) => ({state: 'read', name: f.name || null}), () => ({state: 'read', name: null}))),
      codes: (id) => ask<Codes>(known.codes, id, {state: 'read', list: null}, () => client.fetchQuery(codelistQuery(id)).then((list) => ({state: 'read', list}), () => ({state: 'read', list: null}))),
    }
    for (const row of reviewRows(review)) {
      const field = fieldAt(review.type, row.path)
      const [before, after] = [slotWords(row.change?.before ?? row.after, field, c), slotWords(row.after, field, c)]
      words.set(row.path, {before, after, also: row.change ? alsoChanged(before, after, label(review.type, row.path), t) : [], diff: row.change ? listDifference(before, after) : undefined})
    }
  }
  useEffect(() => {
    live.current = true
    return () => void (live.current = false)
  }, [])
  useEffect(() => {
    if (!of) return
    const timer = setTimeout(() => {
      known.over = true
      known.todo = []
      draw()
    }, READ_LIMIT_MS)
    return () => clearTimeout(timer)
  }, [of])
  useEffect(() => {
    while (known.running < AT_ONCE && known.todo.length) {
      const next = known.todo.shift()!
      known.running++
      void next().finally(() => {
        known.running--
        // An answer after the limit changes nothing: what the editor may be reading stays.
        if (live.current && !known.over && store.current === known) draw()
      })
    }
  })
  return {
    of: (review, path) => all.get(review)!.get(path)!,
    waiting: !!of && (!ready || [...all.values()].some((words) => [...words.values()].some((w) => waiting(w.before) || waiting(w.after)))),
  }
}

/** The stored differences the words above it do not show, a line each. */
export function AlsoChanged({also}: {also: Also[]}): ReactNode {
  const t = useT()
  return also.map((a, i) => (
    <div key={i} className="publish-review-also">
      {t('Also changed: {field}', {field: a.name})} <del aria-label={t('Published')}>{a.before}</del>
      <span aria-hidden="true"> → </span>
      <ins aria-label={t('Will be published')}>{a.after}</ins>
    </div>
  ))
}

const Id = ({id}: {id?: string}) => (id ? <small className="muted"> · {id}</small> : null)

/** One version of a field, drawn. */
export function ReviewValue({words: w}: {words: Words}): ReactNode {
  if (w.kind === 'text')
    return (
      <>
        {w.muted ? <span className="muted">{w.text}</span> : w.text}
        <Id id={w.id} />
        {w.rest && <ReviewValue words={w.rest} />}
      </>
    )
  if (w.kind === 'list')
    return (
      <ul className="publish-review-value">
        {w.items.map((item, i) => (
          <li key={i}>
            {item.head && <strong>{item.head} </strong>}
            <ReviewValue words={item} />
          </li>
        ))}
      </ul>
    )
  if (w.kind === 'rows')
    return (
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
    )
  return <AssetValue asset={w} />
}

/** An image or a file: the picture (images only), its file name and its id, then its other fields (alt text, crop). */
function AssetValue({asset}: {asset: Extract<Words, {kind: 'asset'}>}) {
  const t = useT()
  // No name: this editor may not see the file, so not its picture either.
  return (
    <>
      <span className="review-img">
        {!asset.isFile && asset.name && !asset.waiting && <img src={`${assetUrl(asset.id)}?size=thumb`} alt={asset.alt ?? t('Image')} />}
        <span>
          {asset.name}
          {asset.name ? <Id id={asset.id} /> : <span className="muted">{asset.id}</span>}
        </span>
      </span>
      {asset.rest && <ReviewValue words={asset.rest} />}
    </>
  )
}

/** An item that is gone or new: enough to know it by, and all of it on request. */
function Item({words, as: Mark}: {words: Words; as: 'del' | 'ins'}) {
  const t = useT()
  const short = shortOf(words)
  if (short === undefined) return <Mark><ReviewItem words={words} /></Mark>
  if (short.all) return <Mark>{short.text}</Mark>
  return (
    <>
      <Mark>{short.text}</Mark>{' '}
      <details>
        <summary>{t('Show everything')}</summary>
        <ReviewItem words={words} />
      </details>
    </>
  )
}
const ReviewItem = ({words}: {words: Words}) => (
  <>
    {words.head && <strong>{words.head} </strong>}
    <ReviewValue words={words} />
  </>
)

const Pair = ({before, after}: {before: ReactNode; after: ReactNode}) => {
  const t = useT()
  return (
    <>
      <del aria-label={t('Published')}>{before}</del>
      <span aria-hidden="true"> → </span>
      <ins aria-label={t('Will be published')}>{after}</ins>
    </>
  )
}

/** What changed between two versions, a list item by item: what is gone, new, changed or moved, and how many are the same. */
export function Difference({diff}: {diff: Diff}): ReactNode {
  const t = useT()
  if (diff.kind === 'pair') return <Pair before={<ReviewItem words={diff.before} />} after={<ReviewItem words={diff.after} />} />
  if (diff.kind === 'fields')
    return (
      <dl className="publish-review-fields">
        {diff.fields.map((f) => (
          <div key={f.key}>
            <dt>{f.name}</dt>
            <dd>
              {f.diff ? <Difference diff={f.diff} /> : f.before ? <>{t('Removed')}: <Item words={f.before} as="del" /></> : <>{t('Added')}: <Item words={f.after!} as="ins" /></>}
            </dd>
          </div>
        ))}
      </dl>
    )
  return (
    <>
      <ul className="publish-review-list">
        {diff.entries.map((e, i) => (
          <li key={i} data-item={e.kind}>
            <ListEntry entry={e} />
          </li>
        ))}
        {diff.reordered && <li data-item="order">{t('The order has changed')}</li>}
      </ul>
      {diff.same > 0 && <p className="muted publish-review-same">{!diff.entries.length ? t('Nothing else has changed in them') : diff.same === 1 ? t('1 other is unchanged') : t('{n} others are unchanged', {n: diff.same})}</p>}
    </>
  )
}

function ListEntry({entry: e}: {entry: Entry}): ReactNode {
  const t = useT()
  if (e.kind === 'removed') return <><b>{e.place ? t('Removed from place {n}', {n: e.place}) : t('Removed')}:</b> <Item words={e.words} as="del" /></>
  if (e.kind === 'added') return <><b>{e.place ? t('Added at place {n}', {n: e.place}) : t('Added')}:</b> <Item words={e.words} as="ins" /></>
  if (e.kind === 'moved') return <><b>{t('Moved')}:</b> {e.name && <><strong>{e.name}</strong>, </>}<span className="publish-review-places">{t('from place {from} to {to}', {from: e.from, to: e.to})}</span></>
  return <><b>{t('Changed')}:</b> {e.name && `${e.name}, `}<span className="publish-review-places">{t('place {n}', {n: e.place})}</span>{e.diff && <div><Difference diff={e.diff} /></div>}</>
}
