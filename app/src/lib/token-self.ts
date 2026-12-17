// What a token may do, from Barkpark's GET /v1/auth/token (server/auth.ts describeToken):
// its permissions as far as its seat in this workspace allows, whether it may publish
// (a Contributor seat, barkpark #22762, writes drafts only) and the dataset it is held
// to when bound (#22393). Pure, so the seat rules have a fast test.
import {absoluteEnd} from './session-age.ts'

// `elsewhere`: an API token of another workspace (a dev sign-in's is minted for one).
// `session`: a login session whose permissions come from its seat in this workspace.
// `canAdmin`: Barkpark's explicit seat verdict, never inferred from global permissions.
// `role`: the seat's role here (the user menu shows it, as Sanity's); `name`: a login session's display name.
// `expiresAt`: when the instance ends the token, in unix seconds (lib/session-age.ts); null, never.
// `unknown`: Barkpark did not say (UNKNOWN_SELF).
export type TokenSelf = {permissions: string[]; boundDataset: string | null; session?: boolean; refused?: boolean; unknown?: boolean; canPublish?: boolean; canAdmin?: boolean; elsewhere?: boolean; role?: string; name?: string; userId?: string; expiresAt?: number | null}
type Can = Record<string, boolean>
export type TokenBody = {kind?: string; user?: {id?: string | number}; permissions?: string[]; seat?: {role?: string; can?: Can}; workspace?: {slug?: string}; seats?: {workspace?: {slug?: string}; role?: string; can?: Can}[]; dataset?: string; dataset_bound?: boolean; expires_at?: string | null}

/**
 * Barkpark did not say what a token may do (no answer in time, a failed read, a 5xx): read and
 * write as before, so a blip refuses nothing on its own; but who it is stays unknown (whoAmI's
 * `unchecked`), so a field a role rule may lock waits, and the page says so (task-4ffed14fbf52dc47).
 */
export const UNKNOWN_SELF: Readonly<TokenSelf> = {permissions: ['read', 'write'], boundDataset: null, unknown: true}

/** How long describeToken (server/auth.ts) waits for Barkpark's answer, body and all. */
export const TOKEN_READ_MS = 8000
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** A body in GET /v1/auth/token's shape: a login session or an API token. */
const isTokenBody = (b: unknown): b is TokenBody => isObj(b) && (typeof b.kind === 'string' || Array.isArray(b.permissions))

/**
 * Barkpark's GET /v1/auth/token for a token, read within `ms`: its status, and what the token may
 * do here. No answer in time, a dropped connection, a failed status or a body not in the route's
 * shape: UNKNOWN_SELF (the status, when one came, is still given: describeToken reads 401 and 403).
 */
export async function readSelf(get: (signal: AbortSignal) => Promise<Response>, workspace: string, ms = TOKEN_READ_MS): Promise<{status: number | undefined; self: TokenSelf}> {
  const stop = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<undefined>((r) => (timer = setTimeout(() => (stop.abort(), r(undefined)), ms)))
  try {
    const res = await Promise.race([get(stop.signal), late])
    if (!res?.ok) return {status: res?.status, self: {...UNKNOWN_SELF}}
    const body: unknown = await Promise.race([res.json(), late])
    return {status: res.status, self: isTokenBody(body) ? tokenSelf(body, workspace) : {...UNKNOWN_SELF}}
  } catch {
    return {status: undefined, self: {...UNKNOWN_SELF}}
  } finally {
    clearTimeout(timer)
  }
}

export function tokenSelf(me: TokenBody, workspace: string): TokenSelf {
  // A login session (#22783): its seat in this workspace says what it may do; none, nothing.
  if (me.kind === 'session') {
    const seat = me.seats?.find((s) => s.workspace?.slug === workspace)
    const can = seat?.can ?? {}
    return {permissions: ['read', 'write', 'admin'].filter((p) => can[p]), boundDataset: null, session: true, canAdmin: can.admin === true, canPublish: can.publish !== false, ...(seat?.role && {role: seat.role}), ...(me.user?.id != null && {userId: String(me.user.id)}), expiresAt: absoluteEnd(me.expires_at) ?? null}
  }
  return {
    permissions: (me.permissions ?? ['read', 'write']).filter((p) => me.seat?.can?.[p] !== false),
    boundDataset: me.dataset_bound && me.dataset ? me.dataset : null,
    canAdmin: me.seat?.can?.admin === true,
    canPublish: me.seat?.can?.publish !== false,
    ...(me.seat?.role && {role: me.seat.role}),
    ...(!!me.workspace?.slug && me.workspace.slug !== workspace && {elsewhere: true}),
    expiresAt: absoluteEnd(me.expires_at) ?? null,
  }
}

/**
 * May this request read with the studio's own token (server/barkpark.ts serviceToken)? With
 * sign-in on, only for an editor whose own token reads this workspace: signed out, or seated
 * elsewhere, it would read what they may not (task-73a9f8eafae5fbf1). `editor`: what their
 * token may do here (describeToken); undefined, nobody is signed in.
 */
export function serviceAccess(editor: TokenSelf | undefined): 'ok' | 'signed_out' | 'no_seat' {
  if (!editor || editor.refused) return 'signed_out'
  return editor.permissions.includes('read') && !editor.elsewhere ? 'ok' : 'no_seat'
}
