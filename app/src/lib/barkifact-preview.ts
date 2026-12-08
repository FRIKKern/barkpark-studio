import {parse, serialize, type DefaultTreeAdapterTypes} from 'parse5'
import {linkHref} from './link-href'

const TITLE_SCAN_BYTES = 8192

export function barkifactHtmlTitle(entry: string): string | undefined {
  // P1/4 looks for a title in the first 8 KiB of the UTF-8 entry.
  const bytes = new TextEncoder().encode(entry.slice(0, TITLE_SCAN_BYTES))
  const prefix = new TextDecoder().decode(bytes.subarray(0, TITLE_SCAN_BYTES))
  const html = prefix.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
  for (const [, content] of html.matchAll(/<title(?:\s[^>]*)?>(.*?)<\/title\s*>/gis)) {
    const title = content?.trim()
    if (title) return title
  }
}

const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'"

export function barkifactSrcDoc(entry: string): string {
  // Put the policy before any authored markup. Parse without a live DOM so reading HTML
  // to fence its links can never load the resources it names in Studio.
  const doc = parse(`<!doctype html><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta name="referrer" content="no-referrer">${entry}`)
  const pending: DefaultTreeAdapterTypes.Node[] = [doc]
  for (let node = pending.pop(); node; node = pending.pop()) {
    if ('attrs' in node) {
      node.attrs = node.attrs.filter((attr) => {
        if (attr.name !== 'href') return true
        const safe = linkHref(attr.value)
        if (safe === null) return false
        attr.value = safe
        return true
      })
    }
    if ('childNodes' in node) for (const child of node.childNodes) pending.push(child)
    if ('content' in node) pending.push(node.content)
  }
  return serialize(doc)
}
