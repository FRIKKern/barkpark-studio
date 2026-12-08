import {parse, serialize, type DefaultTreeAdapterTypes} from 'parse5'
import {linkHref} from './link-href'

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
