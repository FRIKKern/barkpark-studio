// Sanity's intent links (/intent/edit/id=…;type=…, /intent/create/type=…;template=…/<params>),
// as other tools and old bookmarks send them: read here, then opened in Structure.

export type Intent =
  | {action: 'edit'; id: string; type?: string; path?: string}
  | {action: 'create'; type: string; template?: string; id?: string; params: Record<string, string>}

/** `edit/id=post-03;type=post` (Sanity's stega links add `mode=presentation;…;path=title`), `create/template=t;type=post/<base64url JSON>`; null if not an intent. */
export function parseIntent(splat: string): Intent | null {
  const [action, rawParams = '', payload] = splat.split('/')
  const params = Object.fromEntries(
    rawParams
      .split(';')
      .filter(Boolean)
      .map((pair) => {
        const at = pair.indexOf('=')
        return at < 0 ? [pair, ''] : [decode(pair.slice(0, at)), decode(pair.slice(at + 1))]
      }),
  ) as Record<string, string>
  // `path`: the field a stega edit link (a site's click-to-edit) points at, `links[_key=="l1"].title`.
  if (action === 'edit' && params.id) return {action, id: params.id, ...(params.type ? {type: params.type} : {}), ...(params.path ? {path: params.path} : {})}
  if (action === 'create' && params.type) return {action, type: params.type, ...(params.template ? {template: params.template} : {}), ...(params.id ? {id: params.id} : {}), params: payload ? decodePayload(payload) : {}}
  return null
}

/** A broken escape (`post%E0`) stays as typed instead of throwing out of parseIntent. */
function decode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** The template parameters Sanity puts after the intent: base64url JSON. */
function decodePayload(payload: string): Record<string, string> {
  try {
    // atob gives one char per byte; the JSON is UTF-8, so decode the bytes (`Blåbær` stays `Blåbær`).
    const bytes = Uint8Array.from(atob(payload.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    const value = JSON.parse(new TextDecoder().decode(bytes)) as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, string>) : {}
  } catch {
    return {}
  }
}
