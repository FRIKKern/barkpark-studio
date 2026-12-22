import {useQuery} from '@tanstack/react-query'
import type {ReactNode} from 'react'
import {anyDocQuery, docQuery, previewTitle, refId, refTypesOf, schemaOf, schemasQuery, type Field} from '../lib/data'
import {isReferenceMembers, memberFor, membersOf, mergedReference} from '../lib/array-members'
import {assetUrl, imageRef} from '../lib/image'
import {isPortableText} from '../lib/pt-diff'
import {showSlot, type Slot} from '../lib/publish-review'
import {reviewText} from '../lib/review-value'
import {useT} from '../lib/i18n'
import {useFileInfo} from './FileInput'

// The values of Publish's review (PublishReviewDialog) in an editor's words: a reference by its
// document's title, a picture as itself, a picked option by its title, lists and objects row by row.
// Rich text is still shown as it is stored: its text alone would hide a changed link or mark.

/** One version of a field: what it holds, or that it is not set or empty. */
export function ReviewSlot({slot, field}: {slot: Slot; field?: Field}) {
  const t = useT()
  return slot.present && slot.value !== null && slot.value !== '' ? <ReviewValue value={slot.value} field={field} /> : <>{showSlot(slot, t)}</>
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isEmpty = (v: unknown) => v === null || v === '' || (typeof v === 'object' && !Object.keys(v as object).length)

function ReviewValue({value, field}: {value: unknown; field?: Field}): ReactNode {
  const t = useT()
  if (isEmpty(value) || isPortableText(value) || (isRecord(value) && Array.isArray(value.blocks))) return showSlot({present: true, value}, t)
  if (typeof value === 'boolean') return value ? t('On') : t('Off')
  if (Array.isArray(value)) {
    const members = field ? membersOf(field) : []
    const refs = isReferenceMembers(members)
    return (
      <ul className="publish-review-value">
        {value.map((item, i) => {
          const of = refs ? mergedReference(members) : memberFor(members, item)
          return (
            <li key={i}>
              {!refs && members.length > 1 && of?.title && <strong>{of.title}</strong>}
              <ReviewValue value={item} field={of} />
            </li>
          )
        })}
      </ul>
    )
  }
  const asset = isRecord(value) ? imageRef(value) : undefined
  if (asset && isRecord(value)) return <AssetValue asset={asset} value={value} field={field} />
  const ref = field?.type === 'reference' || isRecord(value) ? refId(value) : undefined
  if (ref) return <RefName id={ref} field={field} />
  if (isRecord(value)) return <Rows value={value} fields={field?.fields} />
  return (field && reviewText(field, value)) ?? String(value)
}

/** An object's fields, each by its title. Barkpark's own keys (_key, _type) are not content. */
function Rows({value, fields}: {value: Record<string, unknown>; fields?: Field[]}) {
  const t = useT()
  const names: Record<string, string> = {alt: t('Alternative text'), caption: t('Caption'), hotspot: t('Hotspot'), crop: t('Crop')}
  return (
    <dl className="publish-review-value">
      {Object.keys(value)
        .filter((k) => !k.startsWith('_'))
        .map((k) => {
          const field = fields?.find((f) => f.name === k)
          return (
            <div key={k}>
              <dt>{field?.title ?? names[k] ?? k}</dt>
              <dd>
                <ReviewSlot slot={{present: true, value: value[k]}} field={field} />
              </dd>
            </div>
          )
        })}
    </dl>
  )
}

/** An image or a file: the picture (images only) and its file name, then its other fields (alt text, crop). */
function AssetValue({asset, value, field}: {asset: string; value: Record<string, unknown>; field?: Field}) {
  const t = useT()
  const {data: info} = useFileInfo(asset)
  const isFile = field?.type === 'file' || value._type === 'file'
  const {asset: _asset, assetId: _id, url: _url, ...rest} = value
  return (
    <>
      <span className="review-img">
        {!isFile && <img src={`${assetUrl(asset)}?size=thumb`} alt={typeof value.alt === 'string' && value.alt ? value.alt : t('Image')} />}
        {info?.name}
      </span>
      {Object.keys(rest).some((k) => !k.startsWith('_')) && <Rows value={rest} fields={field?.fields} />}
    </>
  )
}

/**
 * A referenced document by its preview title, read as Review changes and the reference field
 * read it. A refused read is checked before any document read earlier, so a title this
 * editor may no longer see is never shown.
 */
function RefName({id, field}: {id: string; field?: Field}) {
  const t = useT()
  const types = refTypesOf(field)
  const {data: schemas = []} = useQuery(schemasQuery)
  const typed = useQuery({...docQuery(types, id), enabled: types.length > 0})
  const any = useQuery({...anyDocQuery(id), enabled: !types.length})
  const {data: target, error} = types.length ? typed : any
  if (error) return <span className="muted">{/→ 40[13]\b/.test(error.message) ? t('You do not have access') : t('Could not load the document')}</span>
  if (target === undefined) return <span className="muted">{t('Loading…')}</span>
  if (target === null) return <span className="muted">{t('The document does not exist')}</span>
  return <>{previewTitle(target, schemaOf(schemas, target._type), t)}</>
}
