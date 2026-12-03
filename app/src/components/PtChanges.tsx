import {ptChanges, type PtChange, type PtPart} from '../lib/pt-diff'
import type {Segment} from '../lib/changes'
import {userColorVars} from '../lib/user-colors'
import {useT} from '../lib/i18n'
import {memberName, membersOf} from '../lib/array-members'
import type {Field} from '../lib/data'
import {Attrs, ImageSide} from './ReviewChanges'

// Review changes for a Portable Text field (lib/pt-diff.ts): each changed block's words,
// removed struck through and added marked, in its author's colour as the other diffs; a
// table cell by cell, each under its row and column; an object block (a callout, an image)
// its changed fields under it, titled as blocks.of declares them, and an image before → after.

const startCase = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase())

export function PtChanges({before, after, author, field}: {before: unknown; after: unknown; author?: string; field?: Field}) {
  const t = useT()
  const by = (what: string) => (author ? t(`${what} by {author}`, {author}) : t(what))
  const words = (segments: Segment[]) => segments.map((s, i) => (s.kind === 'added' ? <ins key={i} title={by('Added')}>{s.text}</ins> : s.kind === 'removed' ? <del key={i} title={by('Removed')}>{s.text}</del> : <span key={i}>{s.text}</span>))
  // What happened to a block or a cell with no words to show (an empty row, a block's formatting).
  const said = (change: PtChange['change']) => <span className="review-pt-note">{t(change === 'added' ? 'Added' : change === 'removed' ? 'Removed' : 'Changed')}</span>
  const part = (p: PtPart, i: number) => (
    <li key={i}>
      <span className="review-pt-where">{p.column ? t('Row {row}, column {column}', {row: p.row, column: p.column}) : t('Row {row}', {row: p.row})}</span>
      {p.segments.length ? words(p.segments) : said(p.change)}
    </li>
  )
  // The block's member in blocks.of, for its title and its fields' titles.
  const member = (type: string) => (field ? membersOf(field).find((m) => memberName(m) === type || m.namedType === type) : undefined)
  const thumb = (asset: string | undefined, what: 'Before' | 'After') => (asset ? <ImageSide asset={asset} alt={t(what)} /> : <span className="review-img-none">{t('No image')}</span>)
  const object = (c: Extract<PtChange, {kind: 'object'}>) => (
    <>
      <span className="review-pt-label">{member(c.type)?.title ?? startCase(c.type)}</span> {(c.change !== 'changed' || (!c.fields.length && !c.image)) && said(c.change)}
      {c.image && (
        <p className="review-img">
          {c.change === 'added' ? <ins title={by('Added')}>{thumb(c.image.after, 'After')}</ins> : c.change === 'removed' ? <del title={by('Removed')}>{thumb(c.image.before, 'Before')}</del> : <>{thumb(c.image.before, 'Before')}<span aria-hidden="true">→</span>{thumb(c.image.after, 'After')}</>}
        </p>
      )}
      {c.fields.length > 0 && <Attrs attrs={c.fields} fields={member(c.type)?.fields} by={by} />}
    </>
  )
  return (
    <ul className="review-diff review-pt" style={userColorVars(author ?? 'unknown')}>
      {ptChanges(before, after).map((c) => (
        <li key={`${c.kind}:${c.key}`} data-kind={c.kind} data-change={c.change}>
          {c.kind === 'text' && (c.segments.some((s) => s.kind !== 'same') ? words(c.segments) : <>{words(c.segments)} {said(c.change)}</>)}
          {c.kind === 'object' && object(c)}
          {c.kind === 'table' && (
            <>
              <span className="review-pt-label">{t('Table')}</span> {(c.change !== 'changed' || !c.parts.length) && said(c.change)}
              {c.parts.length > 0 && <ul className="review-pt-cells">{c.parts.map(part)}</ul>}
            </>
          )}
        </li>
      ))}
    </ul>
  )
}
