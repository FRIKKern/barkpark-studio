import {PortableDoc, type Block, type CoreBlockRenderer, type WikilinkRenderer} from '@portable-doc/react'
import {embedBlocks} from '@portable-doc/react/embed'
import {fieldBlocks} from '@portable-doc/react/field-blocks'
import {imageFileName} from '../lib/image'
import {useT} from '../lib/i18n'
import {objectBlockTitle, objectKinds} from '../lib/object-block'

const readerBlocks = {...fieldBlocks, ...embedBlocks()}
const blockAttributes = (block: Block) => ({'data-bp-id': typeof block.id === 'string' ? block.id : undefined})

const entities: Record<string, string> = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}
const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (char) => entities[char]!)

const heading: CoreBlockRenderer = (block, _ctx, renderDefault) => {
  const html = renderDefault()
  // The Classic editor also offers H4–H6. Keep the reader's inline markup.
  const level = Number(block.level)
  return [4, 5, 6].includes(level) ? html.replace(/^<h2>/, `<h${level}>`).replace(/<\/h2>$/, `</h${level}>`) : html
}

export function PortableDocPreview({blocks, linksOpen, vocabulary}: {blocks: Block[]; linksOpen: boolean; vocabulary: unknown}) {
  const t = useT()
  // Older imports used url. The canvas and the reader use src.
  const value = blocks.map((block) =>
    block?.type === 'image' && block.src == null && typeof block.url === 'string' ? {...block, src: block.url} : block,
  )
  // The image header is the editor's click target for selecting the card on wake.
  const image: CoreBlockRenderer = (block, _ctx, renderDefault) => {
    const html = renderDefault()
    if (!html) return html
    const name = imageFileName(typeof block.src === 'string' ? block.src : undefined, typeof block.alt === 'string' ? block.alt : undefined, t('Image'))
    return `<figure class="pd-image"><div class="pd-image-head"><span class="pd-image-name">${escapeHtml(name)}</span><span class="pd-image-more" aria-hidden="true">…</span></div>${html}</figure>`
  }
  const objects = Object.fromEntries(objectKinds(vocabulary).map((kind) => [kind.name, (block: Block) => {
    const title = objectBlockTitle(kind, block, (yes) => t(yes ? 'Yes' : 'No'))
    return `<div class="pd-object" data-object-type="${escapeHtml(kind.name)}"><span class="pd-object-title">${escapeHtml(title)}</span><span class="pd-image-more" aria-hidden="true">…</span></div>`
  }]))
  const wikilink: WikilinkRenderer = (node, html) => {
    const attrs = node.attrs as {docId?: unknown} | undefined
    const docId = attrs?.docId ?? node.docId
    if (typeof docId !== 'string' || !docId) return html
    const link = linksOpen ? ' role="link" tabindex="0"' : ''
    return html.replace(/^<span /, () => `<span data-doc-id="${escapeHtml(docId)}"${link} `)
  }
  return (
    <PortableDoc
      value={value}
      className="pd-preview"
      blocks={{...objects, ...readerBlocks}}
      blockOverrides={{heading, image}}
      blockAttributes={blockAttributes}
      wikilink={wikilink}
    />
  )
}
