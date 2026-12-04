import type {ActionsResolver, BadgesResolver, DocumentAction, DocumentBadge, DocumentContext} from './plugins.ts'

// Sanity's document.actions and document.badges resolvers, `(prev, context) => [...]`: `prev` is
// the built-in list, each tagged with its `action` name, so a studio can drop or reorder them per
// type (no Delete on settings). The older `(type) => [...]` form only adds to the built-ins.

/** The built-in menu actions a resolver sees in `prev`, by Sanity's names. */
export const BUILTIN_ACTIONS = ['unpublish', 'discardChanges', 'duplicate', 'delete'] as const
export type BuiltinAction = (typeof BUILTIN_ACTIONS)[number]

/** A built-in in `prev`: no item of its own here (the pane draws it), only its name. */
export type TaggedAction = DocumentAction & {action: BuiltinAction}

const tagged = (action: BuiltinAction): TaggedAction => Object.assign(() => null, {action})
const isTagged = (a: DocumentAction): a is TaggedAction => 'action' in a && (BUILTIN_ACTIONS as readonly unknown[]).includes(a.action)

/** The built-ins the resolver keeps, by name, and its own actions, in its order. */
export function resolveDocumentActions(resolver: ActionsResolver | undefined, ctx: DocumentContext): {builtins: Set<BuiltinAction>; custom: DocumentAction[]} {
  if (!resolver) return {builtins: new Set(BUILTIN_ACTIONS), custom: []}
  if (resolver.length < 2) return {builtins: new Set(BUILTIN_ACTIONS), custom: (resolver as (type: string) => DocumentAction[])(ctx.schemaType) ?? []}
  const out = (resolver as (prev: DocumentAction[], context: DocumentContext) => DocumentAction[])(BUILTIN_ACTIONS.map(tagged), ctx) ?? []
  return {builtins: new Set(out.filter(isTagged).map((a) => a.action)), custom: out.filter((a) => !isTagged(a))}
}

/** The studio's badges for the document; there are no built-in ones, so `prev` is empty. */
export function resolveDocumentBadges(resolver: BadgesResolver | undefined, ctx: DocumentContext): DocumentBadge[] {
  if (!resolver) return []
  if (resolver.length < 2) return (resolver as (type: string) => DocumentBadge[])(ctx.schemaType) ?? []
  return (resolver as (prev: DocumentBadge[], context: DocumentContext) => DocumentBadge[])([], ctx) ?? []
}
