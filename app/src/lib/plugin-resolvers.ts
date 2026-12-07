import type {DocumentAction, DocumentBadge} from './plugins.ts'
import type {FooterActionId} from './footer-actions.ts'

/** What Sanity's resolvers get after `prev`: the document's type and id. */
export type DocumentResolverContext = {schemaType: string; documentId: string}
/** An action in `prev`: a built-in is tagged as Sanity tags its own (`.action`: `delete`, `duplicate`, …). */
export type TaggedAction = DocumentAction & {action?: FooterActionId}
/** Sanity's `(prev, context) => [...]`, or the older `(type) => [...]` (custom actions only). */
export type DocumentActionsResolver = ((type: string) => DocumentAction[]) | ((prev: TaggedAction[], context: DocumentResolverContext) => TaggedAction[])
export type DocumentBadgesResolver = ((type: string) => DocumentBadge[]) | ((prev: DocumentBadge[], context: DocumentResolverContext) => DocumentBadge[])

const BUILT_IN: FooterActionId[] = ['schedule', 'duplicate', 'duplicateGroup', 'publishNow', 'editSchedule', 'deleteSchedule', 'unpublish', 'discardChanges', 'delete']

const builtIn = (id: FooterActionId): TaggedAction => Object.assign(() => null, {action: id})

/** Sanity's form names both parameters; one (or none) is the `(type)` form. */
const sanityForm = (resolver: (...args: never[]) => unknown) => resolver.length >= 2

/**
 * The menu's built-in actions a resolver keeps (`builtIns`), and its own (`custom`). Sanity's
 * form gets every built-in in `prev`, so leaving one out (no `delete` on `settings`) takes it
 * from that type's menu; the built-ins keep Sanity's order. The `(type)` form keeps them all.
 */
export function resolveDocumentActions(resolver: DocumentActionsResolver | undefined, ctx: DocumentResolverContext): {builtIns: Set<FooterActionId>; custom: DocumentAction[]} {
  if (!resolver) return {builtIns: new Set(BUILT_IN), custom: []}
  if (!sanityForm(resolver)) return {builtIns: new Set(BUILT_IN), custom: (resolver as (type: string) => DocumentAction[])(ctx.schemaType) ?? []}
  const out = (resolver as (prev: TaggedAction[], context: DocumentResolverContext) => TaggedAction[])(BUILT_IN.map(builtIn), ctx) ?? []
  const isBuiltIn = (a: TaggedAction): a is TaggedAction & {action: FooterActionId} => !!a.action && BUILT_IN.includes(a.action)
  return {builtIns: new Set(out.filter(isBuiltIn).map((a) => a.action)), custom: out.filter((a) => !isBuiltIn(a))}
}

/** The studio's badges for this document; the studio has no built-in badges, so `prev` is empty. */
export function resolveDocumentBadges(resolver: DocumentBadgesResolver | undefined, ctx: DocumentResolverContext): DocumentBadge[] {
  if (!resolver) return []
  if (!sanityForm(resolver)) return (resolver as (type: string) => DocumentBadge[])(ctx.schemaType) ?? []
  return (resolver as (prev: DocumentBadge[], context: DocumentResolverContext) => DocumentBadge[])([], ctx) ?? []
}
