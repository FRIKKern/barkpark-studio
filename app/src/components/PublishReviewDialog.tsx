import {useEffect, useRef, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {approvalRefusal, reviewChanges, reviewRows, TITLE_PATH, type PublishReview, type ReviewChange, type ReviewRow} from '../lib/publish-review'
import {schemaOf, schemasQuery, type Field} from '../lib/data'
import {reasonOf} from '../lib/edits'
import {useT} from '../lib/i18n'
import {DialogBox} from './FocusScopes'
import {Close} from './icons'
import {AlsoChanged, Difference, ReviewValue, useReviewWords, type ReviewWords} from './ReviewValue'
import '../publish-review.css'

/**
 * I6014 (Option B): Publish shows what it will publish before anything goes. The whole
 * public result, and every change against the last published version (other editors' edits
 * and deletions too; on a first publication, the whole document). Only "Publish this
 * version" sends the publish, with that review's signed approval. A refusal for the
 * approval (409 stale, 428, 412) is never retried: the draft stays, the banner says why,
 * the review is asked again and waits for a new confirmation. Cancel drops the review.
 */
export type ReviewDialogProps = {
  /** The document's name, for the heading. */
  title: string
  /** The heading, when it is not Publish's own ("Review and publish “…”"): Schedule publish, Publish now. */
  heading?: string
  /** The confirming button's words, when not "Publish this version", and while it runs ("Publishing…"). */
  action?: string
  busyAction?: string
  /**
   * Saves pending edits and asks for the review, given only once the exact reviewed revision
   * passes the publish's checks (bulk-publish.ts checkedReview); null: nothing to publish.
   */
  prepare: () => Promise<PublishReview | null>
  /** Asks for a fresh review of the saved draft (after a refusal), checked the same way. */
  refresh: () => Promise<PublishReview | null>
  /** Publishes (or schedules) exactly this review. Rejects as Barkpark did. */
  confirm: (review: PublishReview) => Promise<void>
  /** May this seat publish? A contributor's never can, whatever the review says. */
  canPublish: boolean
  labelOf?: (path: string) => string
  onClose: () => void
}

type Banner = 'stale' | 'required' | null

/** A reviewed type's field at a path; the title column is no field. */
function useFieldAt() {
  const {data: schemas = []} = useQuery(schemasQuery)
  return (type: string | undefined, path: string): Field | undefined => (type ? schemaOf(schemas, type)?.fields.find((f) => f.name === path) : undefined)
}

export function PublishReviewDialog({title, heading, action, busyAction, prepare, refresh, confirm, canPublish, labelOf, onClose}: ReviewDialogProps) {
  const t = useT()
  const fieldAt = useFieldAt()
  const label = labelOf ?? ((p: string) => (p === TITLE_PATH ? t('Document title') : p))
  const [review, setReview] = useState<PublishReview | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [banner, setBanner] = useState<Banner>(null)
  const [error, setError] = useState<string>()
  const cancel = useRef<HTMLButtonElement>(null)
  const live = useRef(true)
  const say = (err: unknown) => {
    const msg = (err as Error).message
    return reasonOf(msg) ?? msg
  }
  useEffect(() => {
    live.current = true
    // Closed, the keyboard goes back where it was (the field, or the footer's "…" a Publish by Enter left it on).
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    cancel.current?.focus()
    prepare().then(
      (r) => {
        if (!live.current) return
        if (!r) return onClose() // nothing to publish
        setReview(r)
        setLoading(false)
      },
      (err) => live.current && (setError(say(err)), setLoading(false)),
    )
    return () => {
      live.current = false
      if (opener?.isConnected) opener.focus()
    }
  }, [])
  const close = () => {
    setReview(null) // the signed review is never kept past the dialog
    onClose()
  }
  const reload = async (why: Banner) => {
    setBanner(why)
    setReview(null) // the old review can never be confirmed again
    setLoading(true)
    try {
      const fresh = await refresh()
      if (!live.current) return
      if (!fresh) return close() // nothing left to publish
      setReview(fresh)
    } catch (err) {
      if (live.current) setError(say(err))
    } finally {
      if (live.current) setLoading(false)
    }
  }
  const go = async () => {
    if (!review || !canPublish) return
    const shown = review
    cancel.current?.focus()
    setBusy(true)
    setError(undefined)
    try {
      await confirm(shown)
      if (live.current) close()
    } catch (err) {
      if (!live.current) return
      const refused = approvalRefusal((err as Error).message)
      if (refused) await reload(refused)
      else setError(say(err))
    } finally {
      if (live.current) setBusy(false)
    }
  }
  const words = useReviewWords(review ? [review] : [], fieldAt, (_type, path) => label(path))
  const changes = review ? reviewChanges(review) : []
  const rows = review ? reviewRows(review) : []
  const first = !!review && review.before === null
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <DialogBox className="dialog publish-review" aria-modal="true" aria-labelledby="publish-review-title" onClose={close} data-testid="publish-review">
        <header>
          <h2 id="publish-review-title">{heading ?? t('Review and publish “{title}”', {title})}</h2>
          <button type="button" className="icon-btn" aria-label={t('Close')} onClick={close}>
            <Close />
          </button>
        </header>
        <div className="dialog-body">
          {banner && (
            <p className="warning publish-review-stale" role="alert" data-testid="publish-review-stale">
              {banner === 'stale'
                ? t('This document changed after you opened the review, so nothing was published. Your draft is kept. Check the changes below and confirm again.')
                : t('Barkpark needs a confirmation of the current version, so nothing was published. Your draft is kept. Check the changes below and confirm again.')}
            </p>
          )}
          {loading && <p className="muted" role="status">{t('Reading what will be published…')}</p>}
          {review && (
            <>
              <p>
                {first
                  ? t('First publication: the whole document below becomes public.')
                  : changes.length === 1
                    ? t('1 change since the last publish. It may have been made by someone other than you.')
                    : t('{n} changes since the last publish. They may have been made by someone other than you.', {n: changes.length})}
              </p>
              {!first && (
                <section aria-label={t('Changes')} className="publish-review-changes">
                  <h3>{t('Changes')}</h3>
                  {changes.length === 0 && <p className="muted">{t('No changes against the published version.')}</p>}
                  <ul>
                    {changes.map((c) => (
                      <ChangeItem key={c.path} change={c} label={label(c.path)} words={words.of(review, c.path)} />
                    ))}
                  </ul>
                </section>
              )}
              <section aria-label={t('Public result')} className="publish-review-result">
                <h3>{t('Public result')}</h3>
                <dl>
                  {rows.map((r) => (
                    <ResultItem key={r.path} row={r} label={label(r.path)} words={words.of(review, r.path)} />
                  ))}
                </dl>
              </section>
            </>
          )}
          {!canPublish && <p className="field-error">{t('You cannot publish documents here')}</p>}
          {error && (
            <p className="field-error" role="alert">
              {t('Could not publish: {error}', {error})}
            </p>
          )}
        </div>
        <footer>
          <button type="button" className="btn" ref={cancel} onClick={close}>
            {t('Cancel')}
          </button>
          <button type="button" className="publish" data-testid="publish-review-confirm" disabled={!review || loading || busy || words.waiting || !canPublish} onClick={() => void go()}>
            {busy ? (busyAction ?? t('Publishing…')) : (action ?? t('Publish this version'))}
          </button>
        </footer>
      </DialogBox>
    </div>
  )
}

function ChangeItem({change, label, words}: {change: ReviewChange; label: string; words: ReviewWords}) {
  const t = useT()
  const kind = change.kind === 'added' ? t('Added') : change.kind === 'removed' ? t('Removed') : t('Changed')
  return (
    <li data-change={change.kind} data-path={change.path}>
      <strong>{label}</strong> <span className="publish-review-kind">{kind}</span>
      <div className="publish-review-pair">
        {words.diff ? (
          <Difference diff={words.diff} />
        ) : (
          <>
            <del aria-label={t('Published')}><ReviewValue words={words.before} /></del>
            <span aria-hidden="true"> → </span>
            <ins aria-label={t('Will be published')}><ReviewValue words={words.after} /></ins>
          </>
        )}
      </div>
      <AlsoChanged also={words.also} />
    </li>
  )
}

function ResultItem({row, label, words}: {row: ReviewRow; label: string; words: ReviewWords}) {
  const t = useT()
  return (
    <div data-path={row.path} data-change={row.change?.kind}>
      <dt>{label}</dt>
      <dd>{row.after.present ? <ReviewValue words={words.after} /> : <s>{t('Removed')}</s>}</dd>
    </div>
  )
}

/**
 * Publish selected's review (I6014): every draft that passed its checks, each with its full
 * public result and every change against its published version. One explicit confirmation
 * publishes exactly these reviews; Cancel publishes none of them.
 */
export function BulkPublishReviewDialog({reviews, canPublish, onAnswer}: {reviews: {name: string; review: PublishReview}[]; canPublish: boolean; onAnswer: (confirmed: boolean) => void}) {
  const t = useT()
  const fieldAt = useFieldAt()
  const label = (type: string, path: string) => (path === TITLE_PATH ? t('Document title') : (fieldAt(type, path)?.title ?? path))
  const words = useReviewWords(reviews.map((r) => r.review), fieldAt, label)
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    cancel.current?.focus()
    return () => void (opener?.isConnected && opener.focus())
  }, [])
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onAnswer(false)}>
      <DialogBox className="dialog publish-review" aria-modal="true" aria-labelledby="bulk-publish-review-title" onClose={() => onAnswer(false)} data-testid="bulk-publish-review">
        <header>
          <h2 id="bulk-publish-review-title">{t('Review and publish {n} documents', {n: reviews.length})}</h2>
          <button type="button" className="icon-btn" aria-label={t('Close')} onClick={() => onAnswer(false)}>
            <Close />
          </button>
        </header>
        <div className="dialog-body">
          <p>{t('Each document is published as shown here, including changes made by others. A document that changes before it is published is left as a draft.')}</p>
          {reviews.map(({name, review}) => {
            const changes = reviewChanges(review)
            const first = review.before === null
            return (
              <section key={review.id} aria-label={name} data-doc={review.id}>
                <h3>{name}</h3>
                <p className="muted">
                  {first
                    ? t('First publication: the whole document below becomes public.')
                    : changes.length === 1
                      ? t('1 change since the last publish. It may have been made by someone other than you.')
                      : t('{n} changes since the last publish. They may have been made by someone other than you.', {n: changes.length})}
                </p>
                {!first && (
                  <ul>
                    {changes.map((c) => (
                      <ChangeItem key={c.path} change={c} label={label(review.type, c.path)} words={words.of(review, c.path)} />
                    ))}
                  </ul>
                )}
                <details open={first}>
                  <summary>{t('Public result')}</summary>
                  <dl>
                    {reviewRows(review).map((r) => (
                      <ResultItem key={r.path} row={r} label={label(review.type, r.path)} words={words.of(review, r.path)} />
                    ))}
                  </dl>
                </details>
              </section>
            )
          })}
          {!canPublish && <p className="field-error">{t('You cannot publish documents here')}</p>}
        </div>
        <footer>
          <button type="button" className="btn" ref={cancel} onClick={() => onAnswer(false)}>
            {t('Cancel')}
          </button>
          <button type="button" className="publish" data-testid="bulk-publish-review-confirm" disabled={!canPublish || !reviews.length || words.waiting} onClick={() => onAnswer(true)}>
            {t('Publish these {n} versions', {n: reviews.length})}
          </button>
        </footer>
      </DialogBox>
    </div>
  )
}
