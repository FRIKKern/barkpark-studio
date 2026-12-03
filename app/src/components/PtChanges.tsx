import type {ReactNode} from 'react'
import {ptChanges, type PtAnnotation, type PtChange, type PtPart, type PtSegment} from '../lib/pt-diff'
import {userColorVars} from '../lib/user-colors'
import {useT} from '../lib/i18n'
import {memberName, membersOf} from '../lib/array-members'
import type {Field} from '../lib/data'
import {Attrs, ImageSide} from './ReviewChanges'

// Review changes for a Portable Text field (lib/pt-diff.ts): each changed block's words,
// removed struck through and added marked, in its author's colour as the other diffs; a
// table cell by cell, each under its row and column; an object block (a callout, an image)
// its changed fields under it, titled as blocks.of declares them, and an image before → after.
// A text block is drawn in its style (a heading, a quote, a list item) with its words' marks,
// and notes under it say what changed beyond words: its style, list, formatting, annotations.

const STYLE_LABEL: Record<string, string> = {normal: 'Normal', h1: 'Heading 1', h2: 'Heading 2', h3: 'Heading 3', h4: 'Heading 4', h5: 'Heading 5', h6: 'Heading 6', blockquote: 'Quote'}
const LIST_LABEL: Record<string, string> = {bullet: 'Bulleted list', number: 'Numbered list'}
const MARK_TAG: Record<string, 'strong' | 'em' | 'code' | 'u' | 's'> = {strong: 'strong', em: 'em', code: 'code', underline: 'u', 'strike-through': 's', strikethrough: 's'}
const ANNOTATION_CHANGE = {added: 'Added {annotation}', removed: 'Removed {annotation}', changed: 'Changed {annotation}'} as const
type TextChange = Extract<PtChange, {kind: 'text'}>
// A run of words wrapped in its decorators' tags; a custom decorator as a span naming it.
const styled = (s: PtSegment) => (s.marks ?? []).reduce<ReactNode>((inner, m) => {
  const Tag = MARK_TAG[m]
  return Tag ? <Tag>{inner}</Tag> : <span data-mark={m}>{inner}</span>
}, s.text)

const startCase = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase())

export function PtChanges({before, after, author, field}: {before: unknown; after: unknown; author?: string; field?: Field}) {
  const t = useT()
  const by = (what: string) => (author ? t(`${what} by {author}`, {author}) : t(what))
  const words = (segments: PtSegment[]) => segments.map((s, i) => (s.kind === 'added' ? <ins key={i} title={by('Added')}>{styled(s)}</ins> : s.kind === 'removed' ? <del key={i} title={by('Removed')}>{styled(s)}</del> : <span key={i}>{styled(s)}</span>))
  // What happened to a block or a cell with no words to show (an empty row, a block's formatting).
  const said = (change: PtChange['change']) => <span className="review-pt-note">{t(change === 'added' ? 'Added' : change === 'removed' ? 'Removed' : 'Changed')}</span>
  const part = (p: PtPart, i: number) => (
    <li key={i}>
      <span className="review-pt-where">{p.column ? t('Row {row}, column {column}', {row: p.row, column: p.column}) : t('Row {row}', {row: p.row})}</span>
      {p.segments.length ? words(p.segments) : said(p.change)}
    </li>
  )
  const label = (names: Record<string, string>, name: string | undefined) => (name ? t(names[name] ?? startCase(name)) : t('None'))
  const note = (text: ReactNode, i: number) => <span key={i} className="review-pt-note review-pt-line">{text}</span>
  const annotation = (a: PtAnnotation) => {
    const what = t(ANNOTATION_CHANGE[a.change], {annotation: a.type === 'link' ? t('Link').toLowerCase() : startCase(a.type)})
    const address = a.href && (a.change === 'changed' ? `${a.href.before ?? ''} → ${a.href.after ?? ''}` : a.href.after ?? a.href.before)
    return [what, a.text && `“${a.text}”`, address].filter(Boolean).join(': ')
  }
  // A text block in its style and list, its words marked, then what changed beyond its words.
  const textBlock = (c: TextChange) => {
    const H = /^h[1-6]$/.test(c.style ?? '') ? (c.style as 'h2') : c.style === 'blockquote' ? 'blockquote' : 'p'
    const body = <H className="review-pt-block">{words(c.segments)}</H>
    const notes = [
      c.styleChange && t('Changed block style from {before} to {after}', {before: label(STYLE_LABEL, c.styleChange.before), after: label(STYLE_LABEL, c.styleChange.after)}),
      c.listChange && t('Changed list from {before} to {after}', {before: label(LIST_LABEL, c.listChange.before), after: label(LIST_LABEL, c.listChange.after)}),
      c.formatting && by('Formatting changed'),
      ...(c.annotations ?? []).map(annotation),
    ].filter(Boolean)
    const plain = !notes.length && !c.segments.some((s) => s.kind !== 'same')
    return (
      <>
        {c.listItem ? c.listItem === 'number' ? <ol className="review-pt-list"><li>{body}</li></ol> : <ul className="review-pt-list"><li>{body}</li></ul> : body}
        {notes.map(note)}
        {plain && said(c.change)}
      </>
    )
  }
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
          {c.kind === 'text' && textBlock(c)}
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
