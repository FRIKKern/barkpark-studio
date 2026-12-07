import {renderPortableDocument, type Block, type CoreBlockRenderer, type InlineObjectRenderer, type PortableDocProps, type WikilinkRenderer} from '@portable-doc/react'
import {embedBlocks} from '@portable-doc/react/embed'
import {fieldBlocks} from '@portable-doc/react/field-blocks'
import {imageFileName} from '../lib/image'
import {useT} from '../lib/i18n'
import {objectBlockTitle, objectKinds, type ObjectKind} from '../lib/object-block'

const blockAttributes = (block: Block) => ({'data-bp-id': typeof block.id === 'string' ? block.id : undefined})

const DOCUMENT_ICON =
  '<svg width="25" height="25" viewBox="0 0 25 25" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"><path d="M11.5 4.5V9.5H6.5"></path><path d="M18.5 20.5H6.5V9.5L11.5 4.5H18.5V20.5Z"></path></svg>'
const ELLIPSIS =
  '<svg width="25" height="25" viewBox="0 0 25 25" fill="none"><path d="M6.5 11C7.32843 11 8 11.6716 8 12.5C8 13.3284 7.32843 14 6.5 14C5.67157 14 5 13.3284 5 12.5C5 11.6716 5.67157 11 6.5 11Z" fill="currentColor"></path><path d="M12.5 11C13.3284 11 14 11.6716 14 12.5C14 13.3284 13.3284 14 12.5 14C11.6716 14 11 13.3284 11 12.5C11 11.6716 11.6716 11 12.5 11Z" fill="currentColor"></path><path d="M18.5 11C19.3284 11 20 11.6716 20 12.5C20 13.3284 19.3284 14 18.5 14C17.6716 14 17 13.3284 17 12.5C17 11.6716 17.6716 11 18.5 11Z" fill="currentColor"></path></svg>'

const entities: Record<string, string> = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}
const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) => entities[char]!)

function inlineObjectRenderers(blocks: Block[]): Record<string, InlineObjectRenderer> {
  const renderers = Object.create(null) as Record<string, InlineObjectRenderer>
  for (const block of blocks) {
    if (!block || typeof block !== 'object' || Array.isArray(block)) continue
    const groups = [block.content, ...(Array.isArray(block.items) ? block.items : [])]
    while (groups.length) {
      const nodes = groups.pop()
      if (!Array.isArray(nodes)) continue
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue
        const {type, text, children} = node
        if (typeof type === 'string' && type && type !== 'text' && !children && typeof text === 'string') {
          renderers[type] = (inline) => `<span class="inline-object" data-type="${escapeHtml(type)}">${escapeHtml(inline.text)}</span>`
        }
        if (Array.isArray(children)) groups.push(children)
      }
    }
  }
  return renderers
}

const heading: CoreBlockRenderer = (block, _ctx, renderDefault) => {
  const html = renderDefault()
  // The Classic editor also offers H4–H6. Keep the reader's inline markup.
  const level = Number(block.level)
  return [4, 5, 6].includes(level) ? html.replace(/^<h2>/, `<h${level}>`).replace(/<\/h2>$/, `</h${level}>`) : html
}

export function renderPortableDocPreview(blocks: unknown, linksOpen: boolean, objects: ObjectKind[], t: (key: string) => string): string {
  if (!Array.isArray(blocks)) return ''

  // The image header is the editor's click target for selecting the card on wake.
  const image: CoreBlockRenderer = (block, _ctx, renderDefault) => {
    const directSrc = typeof block.src === 'string' ? block.src : ''
    // Older imports used url. The canvas and the reader use src.
    const src = directSrc || (typeof block.url === 'string' ? block.url : '')
    if (!src.trim()) return ''
    let html = directSrc ? renderDefault() : renderPortableDocument([{...block, src}])
    if (!html) return html
    // The canvas stores uploaded inline images as data URLs.
    if (/^data:image\//i.test(src))
      html = html.replace('src="#"', () => `src="${escapeHtml(src)}"`)
    const name = imageFileName(src, typeof block.alt === 'string' ? block.alt : undefined, t('Image'))
    return `<figure class="pd-image"><div class="pd-image-head"><span class="pd-image-name">${escapeHtml(name)}</span><span class="pd-image-more" aria-hidden="true">${ELLIPSIS}</span></div>${html}</figure>`
  }
  const objectBlocks = Object.fromEntries(objects.map((kind) => [kind.name, (block: Block) => {
    const title = objectBlockTitle(kind, block, (yes) => t(yes ? 'Yes' : 'No'))
    return `<div class="pd-object" data-object-type="${escapeHtml(kind.name)}"><span class="pd-object-media" aria-hidden="true">${DOCUMENT_ICON}</span><span class="pd-object-title">${escapeHtml(title)}</span><span class="pd-image-more" aria-hidden="true">${ELLIPSIS}</span></div>`
  }]))
  const extensions = Object.assign(Object.create(null), objectBlocks, fieldBlocks, embedBlocks()) as PortableDocProps['blocks']
  const blockOverrides = Object.assign(Object.create(null), {heading, image}) as PortableDocProps['blockOverrides']
  const wikilink: WikilinkRenderer = (node, html) => {
    const storedId = (node.attrs as {docId?: unknown} | undefined)?.docId
    const docId = typeof storedId === 'string' ? storedId : node.docId
    const link = typeof docId === 'string' && docId
      ? ` data-doc-id="${escapeHtml(docId)}"${linksOpen ? ' role="link" tabindex="0"' : ''}`
      : ''
    return html.replace(/^<span /, () => `<span${link} `).replace('class="bp-wikilink ', 'class="wikilink bp-wikilink ')
  }
  const html = renderPortableDocument(blocks, {
    blocks: extensions,
    blockOverrides,
    blockAttributes,
    inlineObjects: inlineObjectRenderers(blocks),
    wikilink,
  })
  return html.replace(
    /<a href="(https?:\/\/[^"]*)"([^>]*)>/gi,
    (whole, href: string, attrs: string) => /\starget=/.test(attrs)
      ? whole
      : `<a href="${href}"${attrs} target="_blank" rel="noopener noreferrer">`,
  )
}

export function PortableDocPreview({blocks, linksOpen, vocabulary}: {blocks: Block[]; linksOpen: boolean; vocabulary: unknown}) {
  const t = useT()
  const html = renderPortableDocPreview(blocks, linksOpen, objectKinds(vocabulary), t)
  return <div className="bp-paper-surface pd-preview" dangerouslySetInnerHTML={{__html: html}} />
}
