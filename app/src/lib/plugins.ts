import type {DeskNode} from './desk'
import type {ComponentType, ReactNode} from 'react'
import type {Doc, Field} from './data'
import type {CustomRule} from './custom-rules'
import type {IncomingInput} from './incoming-refs'
import type {DashboardConfig} from './dashboard'
import {conditionKey, type FieldConditions} from './conditions.ts'
import type {ReferenceFilter} from './ref-filter.ts'
import type {LocationsResult} from './location-banner'
import type {MainDocument} from './presentation-routes'
import type {DocumentActionsResolver, DocumentBadgesResolver} from './plugin-resolvers.ts'
import {shortcutCaps} from './hotkeys.ts'

// J65, the plugin surface, after Sanity's: a studio config names extra tools,
// custom field inputs, document actions, document badges and a preview URL.
// The config itself is app/src/studio.config.tsx (or a customer's app/src/studios/<name>.tsx, lib/studio-select.ts); this file is its shape.

/** A navbar tool: `/name` opens `component` under the navbar. */
export type Tool = {name: string; title: string; component: ComponentType}

/** A custom input gets what the default one gets, and can render the default. */
export type InputProps = {field: Field; path: string; value: unknown; onChange: (v: unknown) => void; readOnly?: boolean; renderDefault: () => ReactNode}

/** An action in the footer's "…" menu. `set` edits the draft, like typing in a field. */
/** `set` writes a field, read-only ones too (the action decides, as Sanity's patch.execute); false: the document is locked here, nothing written. */
/** `onComplete` closes the action's dialog, as Sanity's: without running its `onClose` or `onCancel`. */
export type DocumentAction = (ctx: {doc: Doc; set: (field: string, value: unknown) => boolean; onComplete: () => void}) => DocumentActionDescription | null

/**
 * Sanity's DocumentActionDescription: `title` is the item's tooltip (say why it is `disabled`),
 * `tone: 'critical'` draws it red, and a `dialog` of type `confirm` asks first: a click opens it,
 * Confirm runs `onConfirm` (or `onHandle`), Cancel runs `onCancel`; its buttons read
 * `confirmButtonText` and `cancelButtonText` (default Confirm and Cancel). A `dialog` of type
 * `dialog` (`header`, `content`, `footer`) or `popover` (`content`) opens on click in place of
 * `onHandle`, and closing it runs `onClose`. A `shortcut` (`Ctrl+Alt+F`, `mod+shift+k`) shows
 * as key caps and runs the action as a click does, unless it is disabled.
 */
export type DocumentActionDescription = {
  label: string
  onHandle: () => void
  shortcut?: string
  disabled?: boolean
  title?: string
  tone?: 'default' | 'critical'
  dialog?:
    | {type: 'confirm'; message: string; onConfirm?: () => void; onCancel?: () => void; confirmButtonText?: string; cancelButtonText?: string}
    | {type: 'dialog'; header?: ReactNode; content: ReactNode; footer?: ReactNode; onClose: () => void}
    | {type: 'popover'; content: ReactNode; onClose: () => void}
    | null
}

/**
 * What a plugin action's menu item shows: disabled while the plugin or the pane says so, the
 * plugin's own reason before the pane's (`editReason`), red when critical, and its confirm.
 */
export function actionMenuItem(action: DocumentActionDescription, canWrite: boolean, editReason?: string) {
  const dialog = action.dialog?.type === 'confirm' ? action.dialog : undefined
  const other = action.dialog && action.dialog.type !== 'confirm' ? action.dialog : undefined
  let confirmed = false
  return {
    label: action.label,
    disabled: !canWrite || !!action.disabled,
    title: action.title ?? editReason,
    className: action.tone === 'critical' ? 'menu-item danger' : 'menu-item',
    keys: action.shortcut ? shortcutCaps(action.shortcut) : undefined,
    confirm: dialog && {
      message: dialog.message,
      /** The buttons' own texts; unset, the pane's Confirm and Cancel. */
      action: dialog.confirmButtonText,
      cancel: dialog.cancelButtonText,
      tone: action.tone === 'critical' ? ('danger' as const) : ('primary' as const),
      run: async () => {
        ;(dialog.onConfirm ?? action.onHandle)()
        confirmed = true
      },
      /** The dialog closed: after Confirm nothing more, else it was cancelled. */
      close: () => {
        if (!confirmed) dialog.onCancel?.()
      },
    },
    modal: other && {
      header: other.type === 'dialog' ? other.header : undefined,
      content: other.content,
      footer: other.type === 'dialog' ? other.footer : undefined,
      /** The dialog closed by Escape, the backdrop or its close button. */
      close: () => other.onClose(),
    },
  }
}

/** A badge beside the save state, Sanity's colors. */
export type DocumentBadge = (doc: Doc) => {label: string; color?: 'primary' | 'success' | 'warning' | 'danger'; title?: string} | null

export type StudioConfig = {
  /** The studio's name in the navbar, Sanity's `title` ("Gyldendal Agency Studio"); its initials are the logo. */
  title?: string
  tools?: Tool[]
  /** The navbar's and drawer's tools by name (`structure`, `dashboard`, `vision`, a plugin tool's name), in order. Unset: all of them. */
  navbarTools?: string[]
  /**
   * The Dashboard tool (Sanity's @sanity/dashboard), on when this is set: `widgets` in a grid, each
   * one of the studio's own (`{type: 'drafts' | 'recent' | 'tasks' | 'scheduled' | 'members' |
   * 'projectInfo'}`), Sanity's document list (`{type: 'documentList', title, types, order, limit,
   * query, params, createNew}`) or a component of yours (`{name, component, layout: {width}}`). No `widgets`: the
   * default five (lib/dashboard.ts).
   */
  dashboard?: DashboardConfig
  /** J58: the Presentation tool, over the site at `previewUrl`; J61: its routes' main documents. */
  presentation?: {
    previewUrl: string
    mainDocuments?: MainDocument[]
    /**
     * J62: a document's own pages (paths on the site). `undefined`: the type has no pages, no banner.
     * J59: or Sanity's `{locations, message, tone}`: the banner shows `message` in `tone`
     * (`positive`, `caution`, `critical`) instead of the page count.
     */
    locations?: (doc: Doc) => LocationsResult
  }
  form?: {
    /**
     * Keyed `type.path` (`post.excerpt`); a field in an array's items leaves the item out
     * (`post.links.title`), so the input shows in every item, as Sanity's does (inputFor).
     */
    inputs?: Record<string, ComponentType<InputProps>>
    /**
     * Sanity's `hidden` and `readOnly` callbacks, keyed `type.path` (`post.stage`; a field in an
     * array's items leaves the item out, `post.links.title`): `({currentUser, document, parent,
     * value, path}) => boolean`, `currentUser.roles` under Sanity's role names
     * (lib/conditions.ts). Added to the schema's own; a form convenience, not access control.
     */
    conditions?: Record<string, FieldConditions>
    /**
     * Sanity's reference `filter` callback, keyed `type.path` as conditions are (`post.author`;
     * an array of references by the array, `post.authors`): `({document, parent, value, path}) =>
     * ({filter, params})`, a GROQ filter on the search that follows the open document, or
     * `undefined` for none. It wins over the schema's `options.filter` (lib/ref-filter.ts).
     */
    referenceFilters?: Record<string, ReferenceFilter>
    /**
     * Sanity's defineIncomingReferenceDecoration, keyed by type: lists, in that type's form, of
     * the documents that reference the open one, with "Add item" (lib/incoming-refs.ts). A
     * schema declares the same as `desk.incoming`; a name the schema has taken wins.
     */
    incomingReferences?: Record<string, IncomingInput[]>
  }
  /** J18: Sanity's initial value templates: more ways to start a type, offered in every Create new. */
  templates?: Template[]
  /** J18: Sanity's custom structure items, after the type list (or the declared desk) and a divider. */
  structure?: {items: DeskNode[]}
  document?: {
    /**
     * Sanity's `(prev, context) => [...]`: `prev` holds the menu's built-ins, tagged `.action`
     * (`duplicate`, `unpublish`, `discardChanges`, `delete`, …), `context` the `schemaType` and
     * `documentId`; leave one out to drop it for that type. Name both parameters: a one-parameter
     * function is the older `(type) => [...]`, custom actions only (lib/plugin-resolvers.ts).
     */
    actions?: DocumentActionsResolver
    /** The same two forms; `prev` is empty, the studio has no built-in badges. */
    badges?: DocumentBadgesResolver
    /** "Open preview" in the document's "…" menu (Ctrl+Alt+O) when this returns a URL. */
    productionUrl?: (doc: Doc) => string | undefined
    /**
     * Sanity's Rule.custom: rules on a field (`path`) or the whole document, with `document` and
     * `parent` in their context, answering at once or with a Promise (10 s at most). Studio only,
     * as Sanity's custom rules: API writes and imports are not checked by them.
     */
    validation?: (type: string) => CustomRule[]
  }
}

/**
 * A second way to start `schemaType` (Sanity's template): its title in Create new, its
 * starting values. With `parameters` it is offered only where a structure item passes
 * them (a desk node's `child.template`), and `value` is a function of them. Without, `value`
 * may be a function too (Sanity's `() => ({publishedAt: new Date().toISOString()})`), run
 * when Create new lists it.
 */
export type Template = {id: string; title: string; schemaType: string} & (
  | {parameters?: undefined; value: Record<string, unknown> | ((params: Record<string, string>) => Record<string, unknown>)}
  | {parameters: string[]; value: (params: Record<string, string>) => Record<string, unknown>}
)

/** A site route's main document (id, field or Sanity's GROQ filter form): lib/presentation-routes.ts. */
export type {MainDocument}

export const defineStudio = (config: StudioConfig) => config

/** The navbar's name and logo initials ("GA" for "Gyldendal Agency Studio"), as Sanity derives them; words that start with a dash or punctuation give no initial. */
export function studioBrand(title: string | undefined) {
  const name = title?.trim() || 'Barkpark Studio'
  const initials = name.split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w) && !/^studio$/i.test(w)).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || 'B'
  return {name, initials: name === 'Barkpark Studio' ? 'B' : initials}
}

/**
 * J65: the config's input for the field at `path` in a `type` document: keyed as conditions
 * are, with array items left out (`post.links.title` for `links[_key=="a"].title`), else by
 * the exact path.
 */
export function inputFor<T>(inputs: Record<string, T> | undefined, type: string, path: string): T | undefined {
  if (!inputs) return undefined
  return inputs[conditionKey(type, path)] ?? inputs[`${type}.${path}`]
}
