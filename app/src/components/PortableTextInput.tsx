import {createContext, Fragment, memo, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref} from 'react'
import {
  defineAnnotation,
  defineBlockObject,
  defineDecorator,
  defineInlineObject,
  defineTextBlock,
  EditorProvider,
  PortableTextEditable,
  useEditor,
  useEditorSelector,
  type EditorEmittedEvent,
  type EditorSelection,
  type InvalidValueResolution,
  type MutationEvent,
  type PortableTextBlock,
  type RegistrableNode,
} from '@portabletext/editor'
import {defineBehavior, effect} from '@portabletext/editor/behaviors'
import {EventListenerPlugin, NodePlugin} from '@portabletext/editor/plugins'
import {MarkdownShortcutsPlugin} from '@portabletext/plugin-markdown-shortcuts'
import {PasteLinkPlugin, type LinkMatcher} from '@portabletext/plugin-paste-link'
import {createDecoratorGuard, TypographyPlugin} from '@portabletext/plugin-typography'
import {getActiveAnnotations, getActiveStyle, getFocusTextBlock, isActiveAnnotation, isActiveDecorator, isActiveListItem, isSelectionCollapsed, isSelectionExpanded} from '@portabletext/editor/selectors'
import {getSelectionEndPoint, isKeyedSegment, isSelectionCollapsed as isCollapsed} from '@portabletext/editor/utils'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {schemasQuery, type Field} from '../lib/data'
import {imageRef, imageSrc} from '../lib/image'
import {getPath, keyedPath, segments, within} from '../lib/paths'
import {tableEdits, tablesIn} from '../lib/pt-table'
import {insertTable, outerBlock, PtTablePlugin} from './PtTable'
import {uploadFile, uploadReason} from '../lib/upload'
import {UploadProgress} from './UploadProgress'
import {toast} from './Toasts'
import {useFileInfo} from './FileInput'
import {useT} from '../lib/i18n'
import {insertItemProps, ptDeprecated} from '../lib/deprecated'
import {OneLine, oneLineEditable} from '../lib/pt-one-line'
import {SafeLinks} from '../lib/pt-safe-links'
import {annotationHref, refusedUrl} from '../lib/link-href'
import {splitPasteHistory} from '../lib/pt-split-undo'
import {MINE_WAIT_MS, startsHold, waitsForMine as waitsForMineSince} from '../lib/pt-hold'
import {caretAfterSplit} from '../lib/pt-split-caret'
import {asEditorHolds, caretOf, changedBlocks, remoteCarets, remoteBlockPatches, settledRemovals, noteKept, keptBase, type KeptFrom, spanTexts, textPatches, withRemote, freshItems, type RemotePatch, declaredVocabulary, editorSchema, equal, insertable, isOneLine, isOutsideValue, markdownNames, mergeValue, newKey, codeBlockOptions, dialogFields, objectChanges, objectFields, objectTitle, offeredAnnotations, pastesLinks, selectedInlineObject, storedShape, type PtBlock, type PtSchema, type SchemaLike} from '../lib/pt-value'
import {parsePatch} from '@sanity/diff-match-patch'
import {applyText} from '../lib/merge'
import {mergeBlock} from '../lib/pt-keep'
import {applyFix} from '../lib/pt-fix'
import {PtInvalidCard} from './BrokenValues'
import {BlockObjectDialog, type BlockObjectRequest} from './BlockObjectDialog'
import {CodeCard, codeCardLine} from './CodeCard'
import type {CodeOptions} from '../lib/code-input'
import {EditPathContext, ExpandButton, UrlPathContext, WriteUrlPathContext, useExpandArea, type OpenRef} from './Fields'
import {DocIdContext} from './doc-ids'
import {onKeyedMiss, whenSaved} from '../lib/edits'
import {reportSelection, usePresences, type Presence} from '../lib/presence'
import {usePersonNamer} from '../lib/person'
import {byBlock} from '../lib/presence-people'
import {AvatarStack} from './Presence'
import {MenuPopover} from './FocusScopes'
import {PtCommentValue, PtInlineComments, type PtCommentBridge} from './PtInlineComments'
import {BlockIcon, TableIcon, BoldIcon, ChevronDown, CodeIcon, EditIcon, Ellipsis, InlineIcon, ItalicIcon, LinkIcon, OlistIcon, StrikeIcon, Trash, UlistIcon, UnderlineIcon} from './icons'

// S4a (task-7f77f41c95cc6d9f): a richText field holding Portable Text, edited with
// @portabletext/editor (owner decision D2). Text, styles, lists and decorators edit.
// S4b: annotations add, edit and go, in a dialog of the annotation's fields (lib/pt-value.ts
// says where they come from); a reference field is the studio's reference input.
// S4c: Insert adds a declared custom block or inline object; Edit on one opens its fields
// in BlockObjectDialog, the named type's fields where the field declares none.
// A save sets the whole field (lib/edits.ts, fenced on the doc's rev) with every block
// and span the author did not touch exactly as it was stored (lib/pt-value.ts).

const STYLE_LABEL: Record<string, string> = {normal: 'Normal', h1: 'Heading 1', h2: 'Heading 2', h3: 'Heading 3', h4: 'Heading 4', h5: 'Heading 5', h6: 'Heading 6', blockquote: 'Quote'}
const MARKS: Record<string, [label: string, icon: () => ReactNode]> = {
  strong: ['Strong', BoldIcon],
  em: ['Italic', ItalicIcon],
  code: ['Code', CodeIcon],
  underline: ['Underline', UnderlineIcon],
  'strike-through': ['Strike', StrikeIcon],
}
const LISTS: Record<string, [label: string, icon: () => ReactNode]> = {
  bullet: ['Bulleted list', UlistIcon],
  number: ['Numbered list', OlistIcon],
}

const textBlock = defineTextBlock({
  type: 'block',
  render: ({attributes, children, node}) => {
    const style = node.style ?? 'normal'
    const props = {...attributes, className: 'pt-block', 'data-style': style, 'data-list': node.listItem, 'data-level': node.listItem ? (node.level ?? 1) : undefined}
    if (/^h[1-6]$/.test(style)) {
      const H = style as 'h1'
      return <H {...props}>{children}</H>
    }
    if (style === 'blockquote') return <blockquote {...props}>{children}</blockquote>
    return <div {...props}>{children}</div>
  },
})
const decorators = defineDecorator({
  type: '*',
  render: ({children, decorator}) => {
    if (decorator === 'strong') return <strong>{children}</strong>
    if (decorator === 'em') return <em>{children}</em>
    if (decorator === 'code') return <code>{children}</code>
    if (decorator === 'underline') return <u>{children}</u>
    if (decorator === 'strike-through') return <s>{children}</s>
    return <span data-mark={decorator}>{children}</span>
  },
})
// An annotation shows as marked text; the toolbar's button for its type edits it.
const annotations = defineAnnotation({
  type: '*',
  render: ({annotation, children}) => (
    <span className="pt-annotation" data-annotation={annotation._type} title={annotation._type}>
      {children}
    </span>
  ),
})

type ObjectKind = 'block' | 'inline'
type Obj = Record<string, unknown> & {_type: string; _key: string}
type ObjectEdit = {kind: ObjectKind; node: Obj; path: unknown[]}
/** Opens the dialog for a custom block or inline object (Editor holds it). */
const EditObject = createContext<((edit: ObjectEdit) => void) | null>(null)
/** Each annotation type's toolbar Edit, by name: the popover over an annotation opens it too. */
const AnnotationOpeners = createContext<Map<string, () => void> | null>(null)

/** A short line of an object's own text for its card: its first non-empty string, else one a field object holds. */
function preview(node: Obj): string {
  const first = (o: object) => Object.entries(o).find(([k, v]) => !k.startsWith('_') && typeof v === 'string' && v.trim())?.[1] as string | undefined
  const nested = Object.entries(node).filter(([k, v]) => !k.startsWith('_') && v && typeof v === 'object' && !Array.isArray(v))
  return (first(node) ?? nested.map(([, v]) => first(v as object)).find(Boolean) ?? '').trim()
}

/**
 * A custom block: its type's title, a line of its text, and Sanity's "Open menu" (…) with
 * Edit and Remove. A double click edits it too.
 */
function BlockCard({node, path, title, code, readOnly, attributes, children}: {node: Obj; path: unknown[]; title: string; code?: CodeOptions | null; readOnly: boolean; attributes: Record<string, unknown>; children: ReactNode}) {
  const t = useT()
  const editor = useEditor()
  const edit = useContext(EditObject)
  const [menu, setMenu] = useState(false)
  const open = () => !readOnly && edit?.({kind: 'block', node, path})
  // A code block (Sanity's code object): its filename and language, and the code itself under them.
  const line = code ? codeCardLine(node, code) : preview(node)
  // An image block shows its file's name over the image itself, across the card, as Sanity's.
  const image = node._type === 'image' ? imageRef(node) : undefined
  const {data: file} = useFileInfo(image)
  const remove = () => {
    setMenu(false)
    editor.send({type: 'delete.block', at: path as never})
    editor.send({type: 'focus'})
  }
  return (
    <div {...attributes} className="pt-object" data-type={node._type} onDoubleClick={open}>
      {children}
      {/* Draggable, as the editor's own block object (and Sanity's card): drop it between blocks to move it. */}
      <span className="pt-object-head" contentEditable={false} draggable={!readOnly}>
        <span className="pt-object-label">{image ? (file?.name ?? title) : title}</span>
        {line && <span className="pt-object-preview">{line}</span>}
        {!readOnly && edit && (
          // The editor never sees the menu's pointer and keys (it would select the block and take the focus back).
          <span
            className="menu-wrap pt-object-menu"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setMenu(false)}
          >
            <button type="button" className="icon-btn pt-object-more" aria-label={t('Open menu')} data-tip={t('Show more')} data-tip-side="top" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
              <Ellipsis />
            </button>
            {menu && (
              <MenuPopover className="popover menu pt-object-actions" onClose={() => setMenu(false)}>
                <button type="button" role="menuitem" className="menu-item" autoFocus onClick={() => (setMenu(false), open())}>
                  <span className="menu-icon-text">
                    <EditIcon /> {t('Edit')}
                  </span>
                </button>
                <button type="button" role="menuitem" className="menu-item danger" onClick={remove}>
                  <span className="menu-icon-text">
                    <Trash /> {t('Remove')}
                  </span>
                </button>
              </MenuPopover>
            )}
          </span>
        )}
      </span>
      {code && (
        <span className="pt-code-view" contentEditable={false}>
          <CodeCard value={node} options={code} />
        </span>
      )}
      {image && (
        <span className="pt-image-view" contentEditable={false} draggable={!readOnly}>
          <img src={imageSrc(image, 1200, 750)} alt="" decoding="async" />
        </span>
      )}
    </div>
  )
}

/** An inline object: its type's title (and a line of its text); a click selects it, and its popover (InlineObjectPopover) edits or removes it. */
function InlineChip({node, path, title, readOnly, attributes, children}: {node: Obj; path: unknown[]; title: string; readOnly: boolean; attributes: Record<string, unknown>; children: ReactNode}) {
  const editor = useEditor()
  const edit = useContext(EditObject)
  const line = preview(node)
  const select = () => {
    if (readOnly || !edit) return
    const point = {path, offset: 0}
    editor.send({type: 'select', at: {anchor: point, focus: point} as never})
    editor.send({type: 'focus'})
  }
  return (
    <span {...attributes} className="pt-inline-object" data-type={node._type} data-key={node._key}>
      {children}
      <span contentEditable={false} role={readOnly || !edit ? undefined : 'button'} tabIndex={readOnly || !edit ? undefined : -1} onClick={select}>
        {line ? `${title}: ${line}` : title}
      </span>
    </span>
  )
}

/** Custom blocks and inline objects: a card and a chip by type, each opening its dialog. */
function objectNodes(schema: PtSchema, title: (kind: ObjectKind, name: string) => string, tables: boolean, code: (name: string) => CodeOptions | null): RegistrableNode[] {
  return [
    // A table is drawn by its plugin (PtTable), not as a card.
    ...schema.blockObjects.filter((o) => !(tables && o.name === 'table')).map((o) =>
      defineBlockObject({
        type: o.name as 'x',
        render: ({attributes, children, node, path, readOnly}) => (
          <BlockCard node={node as Obj} path={path} title={title('block', o.name)} code={code(o.name)} readOnly={readOnly} attributes={attributes}>
            {children}
          </BlockCard>
        ),
      }),
    ),
    ...schema.inlineObjects.map((o) =>
      defineInlineObject({
        type: o.name as 'x',
        render: ({attributes, children, node, path, readOnly}) => (
          <InlineChip node={node as Obj} path={path} title={title('inline', o.name)} readOnly={readOnly} attributes={attributes}>
            {children}
          </InlineChip>
        ),
      }),
    ),
  ]
}

type Props = {id: string; field: Field; value: PtBlock[] | undefined; onChange: (v: unknown) => void; readOnly?: boolean; openRef: OpenRef}

export default function PortableTextInput(props: Props) {
  // A value from elsewhere (another editor, a restore, Discard changes) remounts the
  // editor on it; this input's own saves coming back do not. `mine` is what this input has sent.
  const mine = useRef<unknown[]>([])
  const [base, setBase] = useState(() => ({value: props.value ?? [], n: 0}))
  const focused = useRef(false)
  // A blur looks again at a value that came in while the author was typing.
  const [blurs, setBlurs] = useState(0)
  const incoming = props.value ?? []
  useEffect(() => {
    if (!isOutsideValue(incoming, mine.current.at(-1) ?? base.value, mine.current)) return
    // Not while the author is typing: the field's own save merges theirs (lib/edits.ts).
    if (focused.current) return
    mine.current = []
    setBase((b) => ({value: incoming, n: b.n + 1}))
  }, [incoming, base.value, blurs])
  // The editor's schema names every field an annotation may hold, some of them read off the
  // schemas (a reference's targets): it mounts once they are here (the form has them already).
  const {data: schemas} = useQuery(schemasQuery)
  // J40: comments on spans of the text, kept while the editor remounts (PtInlineComments).
  const [comments] = useState<PtCommentBridge>(() => ({}))
  if (!schemas) return null
  // The editor takes readOnly once, when it mounts: a change remounts it.
  return (
    <>
      <Editor key={`${base.n}-${!!props.readOnly}`} {...props} schemas={schemas} stored={base.value} mine={mine} focused={focused} onBlur={() => setBlurs((n) => n + 1)} comments={comments} />
      <PtInlineComments bridge={comments} field={props.id} title={props.field.title ?? props.field.name} />
    </>
  )
}

type Shared = {mine: {current: unknown[]}; focused: {current: boolean}; onBlur: () => void}

function Editor({id, field, value, stored, schemas, onChange, readOnly, openRef, mine, focused, onBlur, comments}: Props & Shared & {stored: PtBlock[]; schemas: SchemaLike[]; comments: PtCommentBridge}) {
  const t = useT()
  const schema = useMemo(() => editorSchema(field, stored, schemas), [field, stored, schemas])
  // Tables (lib/pt-table.ts): where the field takes them, or the text holds one already.
  const tables = useMemo(() => tablesIn(field, stored).on, [field, stored])
  const nodes = useMemo(() => [textBlock, decorators, annotations, ...objectNodes(schema, (kind, name) => objectTitle(field, kind, name, schemas), tables, (name) => codeBlockOptions(field, name))], [schema, field, schemas, tables])
  const [objectEdit, setObjectEdit] = useState<ObjectEdit | null>(null)
  // A value the editor can't read: it stays read-only and nothing is saved from it. With the
  // editor's resolution, Sanity's card offers its fix (lib/pt-fix.ts) or Ignore; the fixed value
  // comes back as another value and remounts the editor (PortableTextInput).
  const [invalid, setInvalid] = useState<{resolution: InvalidValueResolution | null} | null>(null)
  const [ignored, setIgnored] = useState(false)
  const fixed = useMemo(() => (invalid?.resolution ? applyFix(stored, invalid.resolution.patches) : null), [invalid, stored])
  // The toolbar waits for the editor to have read the value (its 'ready').
  const [ready, setReady] = useState(false)
  const locked = readOnly || !!invalid
  const urlPath = useContext(UrlPathContext)
  const writePath = useContext(WriteUrlPathContext)
  const first = urlPath?.startsWith(`${id}[`) ? segments(urlPath.slice(id.length))[0] : undefined
  const wantedKey = first && 'key' in first && within(urlPath!, keyedPath(id, first.key)) ? first.key : undefined
  const wanted = !invalid && wantedKey !== undefined
    ? (value ?? stored).find((block) => block?._key === wantedKey && schema.blockObjects.some((object) => object.name === block._type) && !(tables && block._type === 'table'))
    : undefined
  const previousKey = useRef<string | undefined>(undefined)
  const saveBlock = useRef<(() => boolean) | null>(null)
  const followBlock = useEffectEvent((key: string | undefined, node: PtBlock | undefined) => {
    const previous = previousKey.current
    previousKey.current = key
    const editing = objectEdit?.kind === 'block' ? objectEdit.node._key : undefined
    // Within a block, keep the same dialog and its draft as the path moves between fields.
    if (node && editing === key) return
    const leaving = editing !== undefined && (node || editing === previous)
    // A jump away is a close for the block's edits too, with the same URL checks as Close.
    if (leaving && saveBlock.current?.() === false) {
      writePath?.(keyedPath(id, editing))
      return
    }
    if (node) setObjectEdit({kind: 'block', node: node as Obj, path: [{_key: key}]})
    else if (leaving) setObjectEdit(null)
  })
  useEffect(() => followBlock(wantedKey, wanted), [wantedKey, wanted])
  const openObject = useCallback((edit: ObjectEdit) => {
    setObjectEdit(edit)
    if (edit.kind === 'block') writePath?.(keyedPath(id, edit.node._key))
  }, [id, writePath])
  const blockPath = objectEdit?.kind === 'block' ? keyedPath(id, objectEdit.node._key) : undefined
  const closeObject = () => {
    setObjectEdit(null)
    if (blockPath && urlPath && within(urlPath, blockPath)) writePath?.(id.match(/^(.*\])\.[^\]]*$/)?.[1])
  }
  // Writes one path of the doc (lib/edits.ts): none in a dialog, where the whole value goes back.
  const editPath = useContext(EditPathContext)
  const openers = useMemo(() => new Map<string, () => void>(), [])
  // Expanded over the document pane and back, as the canvas body (J35): the same editor
  // stays mounted (only its frame moves), so caret, selection and edits are kept.
  const box = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const area = useExpandArea(box, expanded)
  const toggle = () => {
    setExpanded((x) => !x)
    requestAnimationFrame(() => getSelection()?.focusNode?.parentElement?.scrollIntoView({block: 'nearest'}))
  }
  return (
    <div
      className="pt-input"
      ref={box}
      data-readonly={locked || undefined}
      data-ready={ready || undefined}
      data-expanded={expanded || undefined}
      data-one-line={isOneLine(field) || undefined}
      style={expanded ? area : undefined}
      // Cmd/Ctrl+Enter toggles, as Sanity's; Escape in the text collapses. Not from a dialog
      // (its keys come through React's tree too) and not over an open menu.
      onKeyDownCapture={(e) => {
        const inText = (e.target as HTMLElement).closest?.('.pt-editable') && box.current?.contains(e.target as Node)
        if (locked || !inText) return
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.altKey) return e.preventDefault(), e.stopPropagation(), toggle()
        if (expanded && e.key === 'Escape' && !box.current?.querySelector('[role="menu"]')) e.preventDefault(), e.stopPropagation(), toggle()
      }}
    >
      <EditorProvider initialConfig={{schemaDefinition: schema, initialValue: stored as PortableTextBlock[], readOnly: locked}}>
        <SafeLinks urlFields={(type) => urlFieldNames(field, type, stored, schemas)} />
        <OneLine field={field} />
        <NodePlugin nodes={nodes} />
        {tables && <PtTablePlugin />}
        {!locked && <SanityPlugins field={field} stored={stored} />}
        <Saver id={id} tables={tables} stored={stored} incoming={value} onChange={invalid ? () => {} : onChange} editPath={invalid ? null : editPath} onInvalid={(resolution) => setInvalid({resolution})} onReady={() => setReady(true)} mine={mine} focused={focused} onBlur={onBlur} />
        <PtCommentValue bridge={comments} ready={ready} />
        {invalid?.resolution && !ignored ? (
          <PtInvalidCard resolution={invalid.resolution} onIgnore={() => setIgnored(true)} onFix={fixed === null || readOnly ? null : () => onChange(fixed)} />
        ) : invalid && (
          <p className="pt-note" role="status">
            {t('This text holds content the editor cannot read. It is shown read-only and kept as it is.')}
          </p>
        )}
        <EditObject.Provider value={locked ? null : openObject}>
          <AnnotationOpeners.Provider value={openers}>
            {!locked && <Toolbar id={id} field={field} stored={stored} schemas={schemas} openRef={openRef} ready={ready} tables={tables} />}
            <Editable id={id} oneLine={isOneLine(field)} />
            {!locked && <AnnotationPopover field={field} />}
            {!locked && <InlineObjectPopover field={field} schemas={schemas} />}
            {!locked && <ImagePaste field={field} />}
          </AnnotationOpeners.Provider>
        </EditObject.Provider>
        {!locked && <ExpandButton expanded={expanded} aria-pressed={expanded} className="icon-btn body-expand pt-expand" onMouseDown={(e) => e.preventDefault()} onClick={toggle} />}
        {objectEdit && <ObjectDialog key={JSON.stringify(objectEdit.path)} id={id} blockPath={blockPath} saveRef={saveBlock} readOnly={locked} edit={objectEdit} field={field} stored={stored} schemas={schemas} openRef={openRef} onClose={closeObject} />}
      </EditorProvider>
    </div>
  )
}

// Smart quotes, dashes and arrows, never inside code (Sanity's guard).
const typographyGuard = createDecoratorGuard({decorators: ({context}) => context.schema.decorators.flatMap((d) => (d.name === 'code' ? [] : [d.name]))})

/**
 * The plugins Sanity's Portable Text input runs by default (its PortableTextEditorPlugins):
 * Markdown shortcuts for what the field declares, a URL pasted over text links it, and
 * smart typography.
 */
function SanityPlugins({field, stored}: {field: Field; stored: PtBlock[]}) {
  const md = useMemo(() => markdownNames(field), [field])
  const links = useMemo(() => pastesLinks(field, stored), [field, stored])
  // Sanity's own matcher: the schema's `link` with a string `href`.
  const link = useMemo<LinkMatcher>(
    () =>
      ({context, value}) =>
        links && context.schema.annotations.find((a) => a.name === 'link')?.fields.some((f) => f.name === 'href' && f.type === 'string') ? {_type: 'link', href: value.href} : undefined,
    [links],
  )
  return (
    <>
      <MarkdownShortcutsPlugin
        boldDecorator={() => md.boldDecorator}
        codeDecorator={() => md.codeDecorator}
        italicDecorator={() => md.italicDecorator}
        strikeThroughDecorator={() => md.strikeThroughDecorator}
        defaultStyle={() => md.defaultStyle}
        blockquoteStyle={() => md.blockquoteStyle}
        headingStyle={({props}) => md.headingStyle(props.level)}
        orderedList={() => md.orderedList}
        unorderedList={() => md.unorderedList}
      />
      <PasteLinkPlugin link={link} />
      <TypographyPlugin guard={typographyGuard} />
    </>
  )
}

/** How long after this editor's last keystroke another editor's text waits (a word's letters come faster). */
const WORD_PAUSE_MS = 500
/** A text patch's span, as `block/span` (lib/pt-value.ts spanTexts). */
const spanKeys = (p: RemotePatch) => p.path.flatMap((s) => (typeof s === 'string' ? [] : [(s as {_key: string})._key])).join('/')

/**
 * The text, with the other editors' carets over it where they are, as Sanity's: a line in their
 * presence colour with a dot on top (their name on hover), their selection tinted. From their
 * presence in this field, so a caret goes when its editor leaves the field. Drawn on a layer
 * over the text, never in it (task-5318637e9d1cfc7e): as range decorations they split the text
 * a caret sat in, and this editor's own selection there fell to the block's start. Their
 * avatars on the same layer at the right edge of the block their caret is in (J07, Sanity's).
 */
function Editable({id, oneLine}: {id: string; oneLine: boolean}) {
  const docId = useContext(DocIdContext)
  const nameOf = usePersonNamer()
  const present = usePresences().filter((p) => p.documentId === docId && p.field === id && p.selection)
  const here = present.map((p) => ({...p, name: nameOf(p.name) ?? p.name}))
  const key = JSON.stringify(here.map((p) => [p.sessionId, p.color, p.name, p.selection]))
  // The value only while another editor's caret is here: text moving under a caret moves it.
  const anyone = here.length > 0
  const value = useEditorSelector(useEditor(), (s) => (anyone ? s.context.value : undefined))
  const layer = useRef<HTMLDivElement>(null)
  const [marks, setMarks] = useState<CaretMark[]>([])
  const [stacks, setStacks] = useState<BlockStack[]>([])
  useLayoutEffect(() => {
    const box = layer.current?.parentElement
    const text = document.getElementById(id)
    if (!anyone || !box || !text) return setMarks((m) => (m.length ? [] : m)), setStacks((s) => (s.length ? [] : s))
    const carets = remoteCarets(value, here)
    // AvatarStack names them itself: the people as presence has them.
    const groups = byBlock(value, present)
    let frame = 0
    const draw = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        // The layer over the text's box, its marks clipped to what is scrolled into view.
        const b = box.getBoundingClientRect()
        const t = text.getBoundingClientRect()
        Object.assign(layer.current!.style, {left: `${t.left - b.left}px`, top: `${t.top - b.top}px`, width: `${t.width}px`, height: `${t.height}px`})
        const next = caretMarks(text, carets)
        setMarks((m) => (JSON.stringify(m) === JSON.stringify(next) ? m : next))
        const placed = blockStacks(text, groups)
        setStacks((s) => (JSON.stringify(s) === JSON.stringify(placed) ? s : placed))
      })
    }
    draw()
    const resized = new ResizeObserver(draw)
    resized.observe(text)
    text.addEventListener('scroll', draw)
    return () => (cancelAnimationFrame(frame), resized.disconnect(), text.removeEventListener('scroll', draw))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the people, by value
  }, [id, key, value, anyone])
  return (
    <>
      <Text id={id} oneLine={oneLine} />
      <div ref={layer} className="pt-remote-layer" aria-hidden>
        {marks.map((m) => (
          <Fragment key={m.id}>
            {m.rects.map((r, i) => (
              <div key={i} className="pt-remote-selection" style={{'--who': m.color, left: r.x, top: r.y, width: r.w, height: r.h} as React.CSSProperties} />
            ))}
            {m.caret && (
              <div className="pt-remote-caret" style={{'--who': m.color, left: m.caret.x, top: m.caret.y, height: m.caret.h} as React.CSSProperties} data-testid={`presence-cursor-${m.name}`} title={m.name}>
                <span className="pt-remote-caret__dot" />
              </div>
            )}
          </Fragment>
        ))}
        {stacks.map((s) => (
          <span key={s.key} className="pt-block-presence" style={{top: s.y, right: s.right}} data-testid={`pt-block-presence-${s.key}`}>
            <AvatarStack people={s.people} max={2} />
          </span>
        ))}
      </div>
    </>
  )
}

type Box = {x: number; y: number; w: number; h: number}
type CaretMark = {id: string; name: string; color: string; caret?: {x: number; y: number; h: number}; rects: Box[]}
type CaretPoint = {path: unknown[]; offset: number}

/** A point in the editor's value as a DOM point in its text (null when that span is not drawn). */
function domPoint(text: HTMLElement, p: CaretPoint): [Node, number] | null {
  const [block, , span] = p.path as [{_key: string}, string, {_key: string}]
  const path = `[_key=="${block._key}"].children[_key=="${span._key}"]`
  const el = [...text.querySelectorAll('[data-pt-path]')].find((e) => e.getAttribute('data-pt-path') === path)
  const node = el?.querySelector('[data-pt-text]')?.firstChild ?? el?.querySelector('[data-pt-zero-width]')?.firstChild
  if (!node) return null
  return [node, node.nodeType === Node.TEXT_NODE && el!.querySelector('[data-pt-text]') ? Math.min(p.offset, (node as Text).length) : 0]
}

type BlockStack = {key: string; y: number; right: number; people: Presence[]}

/** Each block's people at that block's right edge, in the layer's box; a block not drawn has none. */
function blockStacks(text: HTMLElement, groups: {key: string; people: Presence[]}[]): BlockStack[] {
  const at = text.getBoundingClientRect()
  // In the text's right gutter (styles.css), clear of its scrollbar.
  const right = Math.round(at.width - text.clientLeft - text.clientWidth + 4)
  return groups.flatMap(({key, people}) => {
    const el = [...text.children].find((e) => e.getAttribute('data-pt-path') === `[_key=="${key}"]`)
    return el ? [{key, y: Math.round(el.getBoundingClientRect().top - at.top), right, people}] : []
  })
}

/** Where the carets and selections fall, in the layer's box (the text's, as it is scrolled). */
function caretMarks(text: HTMLElement, carets: ReturnType<typeof remoteCarets<{sessionId: string; name: string; color: string}>>): CaretMark[] {
  const at = text.getBoundingClientRect()
  const rel = (r: DOMRect): Box => ({x: Math.round(r.left - at.left), y: Math.round(r.top - at.top), w: Math.round(r.width), h: Math.round(r.height)})
  const out = new Map<string, CaretMark>()
  for (const {person, kind, selection} of carets) {
    const mark = out.get(person.sessionId) ?? {id: person.sessionId, name: person.name, color: person.color, rects: []}
    out.set(person.sessionId, mark)
    const [from, to] = 'backward' in selection && selection.backward ? [selection.focus, selection.anchor] : [selection.anchor, selection.focus]
    const start = domPoint(text, from)
    const end = domPoint(text, to)
    if (!start || !end) continue
    const range = document.createRange()
    range.setStart(...start)
    range.setEnd(...end)
    if (kind === 'selection') mark.rects = [...range.getClientRects()].filter((r) => r.width > 0).map(rel)
    else {
      const r = range.getClientRects()[0] ?? (start[0].parentElement ?? text).getBoundingClientRect()
      const b = rel(r)
      mark.caret = {x: b.x, y: b.y, h: b.h}
    }
  }
  return [...out.values()]
}

const Text = memo(function Text({id, oneLine}: {id: string; oneLine: boolean}) {
  const t = useT()
  // Empty: Sanity's grey "Empty" on the first line (task-fdcba3b9c695bf15).
  const placeholder = useCallback(() => <span className="pt-placeholder">{t('Empty')}</span>, [t])
  return <PortableTextEditable id={id} className="pt-editable" aria-labelledby={`${id}-label`} renderPlaceholder={placeholder} {...oneLineEditable(oneLine)} />
})

/** Saves an edit as the merged value; nothing at all when the merge equals what is stored. */
function Saver({id, tables, stored, incoming, onChange, editPath, onInvalid, onReady, mine, focused, onBlur}: Shared & {id: string; tables: boolean; stored: PtBlock[]; incoming: unknown; onChange: (v: unknown) => void; editPath: ((path: string, value: unknown) => void) | null; onInvalid: (resolution: InvalidValueResolution | null) => void; onReady: () => void}) {
  const editor = useEditor()
  const docId = useContext(DocIdContext)
  const qc = useQueryClient()
  const seen = useRef<PtBlock[] | null>(null)
  const last = useRef<unknown>(stored)
  // The editor's own value at its previous change: a block is this editor's edit when it
  // differs from that, not from the last save (another editor's block it has not drawn yet,
  // its patch deferred while this one types, would read as an edit and go back stale).
  const before = useRef<unknown>(stored)
  // What the editor holds of the server's: its own changes as emitted, and every patch of
  // another editor's given to it (their text too). A block both changed merges from this
  // (lib/pt-merge.ts): their words it has drawn are not theirs to add again, and theirs it
  // has not drawn yet (held while this editor types) are not this editor's to take out.
  const drawn = useRef<unknown>(stored)
  const asStored = useCallback((value: PortableTextBlock[]) => mergeValue(stored, seen.current ?? stored, value as PtBlock[]), [stored])
  const pasteHistory = useMemo(() => splitPasteHistory(editor, () => ({
    base: drawn.current,
    now: docId ? getPath(qc.getQueryData(['doc', docId]), id) : drawn.current,
    asStored,
  })), [editor, qc, docId, id, asStored])
  const savesByPath = !!editPath
  useEffect(() => (savesByPath ? pasteHistory.listen() : undefined), [pasteHistory, savesByPath])
  // Each block's versions as the server sent them (`incoming`), and when this editor last
  // sent each block: a block that reads as one the server sent since this editor last sent it
  // is theirs (drawn, or not drawn yet), never sent back as this editor's edit.
  const seq = useRef(0)
  const sentAt = useRef(new Map<string, number>())
  const sentWhen = useRef(new Map<string, number>())
  const fromServer = useRef(new Map<string, {block: unknown; at: number}[]>())
  // The editor's value as the server last sent it, and each span's text (`block/span`, a
  // table's cell's with its table, row and cell before them) as
  // this editor has accounted for it since: its own typing applied, and others' given to it.
  // Text that comes in different from that is another editor's (remoteBlockPatches). The
  // texts its own typing wrote in the last 10 s: an older echo of those is never theirs.
  const known = useRef<unknown>(stored)
  const text = useRef(new Map<string, string>())
  const wrote = useRef<{at: string; text: string; when: number}[]>([])
  // `under`: the path to the list `blocks` are items of, when that is in a table.
  const remember = (blocks: unknown[], under: unknown[] = []) => {
    const keys = under.filter((s): s is {_key: string} => typeof s === 'object')
    for (const [at, t] of spanTexts(blocks, keys.map((k) => `${k._key}/`).join(''), keys.length)) text.current.set(at, t)
  }
  const theirs = (key: string, block: unknown) =>
    (fromServer.current.get(key) ?? []).some((r) => r.at > (sentAt.current.get(key) ?? 0) && equal(asEditorHolds(r.block), asEditorHolds(block)))
  // The same for one spot of a table (a cell's block, a row's cells: lib/pt-table.ts tableEdits).
  const theirsIn = (key: string, at: string, path: string, value: unknown) => {
    const depth = path.split('[_key==').length
    const held = (v: unknown) => (Array.isArray(v) ? v.map((x) => asEditorHolds(x, depth)) : asEditorHolds(v, depth - 1))
    return (fromServer.current.get(key) ?? []).some((r) => r.at > (sentAt.current.get(at) ?? 0) && equal(held(getPath({v: r.block}, `v${path}`)), held(value)))
  }
  const batchedHistory = useRef<MutationEvent | null>(null)
  const on = (event: EditorEmittedEvent) => {
    if (event.type === 'focused') focused.current = true
    if (event.type === 'blurred') (focused.current = false), onBlur(), docId && reportSelection(docId, null)
    // D11: this editor's caret goes out with its presence, for the others' text.
    if (event.type === 'selection' && focused.current && docId) reportSelection(docId, caretOf(event.selection))
    if (event.type === 'selection') (window as {__ptCarets?: unknown[]}).__ptCarets?.push(event.selection) // e2e probe: the caret as the editor has it
    if (event.type === 'invalid value') return onInvalid(event.resolution)
    // The editor's own reading of the stored value, before any edit: what an untouched block looks like.
    if (event.type === 'ready') (seen.current = (editor.getSnapshot().context.value ?? []) as PtBlock[]), onReady()
    // Each keystroke as it lands; `mutation` comes batched. A paste or split holds their frames
    // until it is emitted; typing does not (lib/pt-hold.ts).
    if (event.type === 'patch') (typing.current = Date.now()), startsHold(event.patch) && (unsent.current ||= Date.now())
    if (event.type !== 'mutation') return
    if (pasteHistory.hasPending()) {
      // The editor can emit several native mutation values in one flush. Save the last
      // value once, using the recovered state as the base for any edits after history.
      if (!batchedHistory.current) queueMicrotask(() => {
        const last = batchedHistory.current
        batchedHistory.current = null
        if (last) save(last)
      })
      batchedHistory.current = event
    } else save(event)
  }
  const save = (event: MutationEvent) => {
    unsent.current = 0
    seen.current ??= stored
    const value = pasteHistory.valueForMutation(event.value)
    const merged = asStored(value ?? [])
    const next = merged.length ? merged : undefined
    const prior = before.current
    before.current = next
    const base = drawn.current
    drawn.current = next
    const splitChange = pasteHistory.take(base, value, asStored)
    const history = editPath && splitChange
    const there = docId ? getPath(qc.getQueryData(['doc', docId]), id) : undefined
    if (history && !history.changed) {
      show(next, history.apply(there), new Map(spanTexts(next)))
      return void release.current()
    }
    // Typing alone: its diff-match-patch goes onto each span as stored now, so another
    // editor's words in that span stay (two editors in one block, as Sanity's).
    const typed = !history && editPath && textPatches(event.patches)
    if (typed) {
      last.current = next
      mine.current = [...mine.current.slice(-19), next ?? []]
      for (const t of typed) {
        // The span where it is: in a block of the field, or of a table's cell (`t.path`, from the field).
        const {at} = t
        const own = parsePatch(t.value)
        const had = getPath({v: known.current}, `v${t.path}`)
        const from = text.current.get(at) ?? (typeof had === 'string' ? had : '')
        text.current.set(at, applyText(own, from))
        wrote.current = [...wrote.current.filter((w) => Date.now() - w.when < 10_000), {at, text: text.current.get(at)!, when: Date.now()}]
        sentAt.current.set(t.block, ++seq.current)
        sentAt.current.set(t.inBlock, seq.current)
        sentWhen.current.set(t.block, Date.now())
        editPath(`${id}${t.path}`, (now: unknown) => applyText(own, typeof now === 'string' ? now : ''))
      }
      release.current()
      return
    }
    // Nothing new: frames that waited for this emit go now (else they wait for the timer).
    if (!history && equal(next ?? [], last.current ?? [])) return void release.current()
    // Blocks edited in place go as `field[_key=="…"]` sets, those blocks only (a 300-block
    // body sent 337 KB a keystroke whole); a block that came, went or moved sends the field.
    const parts = !history && editPath && next ? changedBlocks(prior, next)?.filter((p) => !theirs(p.key, p.block)) ?? null : null
    last.current = next
    mine.current = [...mine.current.slice(-19), next ?? []]
    // A table's change goes as the cells, rows and blocks it changed (lib/pt-table.ts), never
    // the table whole: another editor's words in another cell are not in what is sent.
    const fine = parts?.map((p) => {
      const was = Array.isArray(prior) ? (prior as PtBlock[]).find((b) => b?._key === p.key) : undefined
      return {...p, was, edits: tables ? tableEdits(was, p.block) : null}
    })
    // Blocks came or went there since the editor drew them (another editor's paste split one):
    // the field whole, so a block both changed merges with the blocks around it (lib/pt-merge.ts).
    const keys = (v: unknown) => (Array.isArray(v) ? v.map((b) => (b as PtBlock)?._key).join('\u0000') : '')
    const shifted = Array.isArray(there) && keys(there) !== keys(base)
    let saved: unknown = next
    // Their frames that waited for this change are in what the save merges onto (`now`, read
    // here, after them): for what it merges, made into patches as well, theirs went in twice.
    // The field whole: all of them. Blocks by their key: those blocks (the rest still come).
    const took = (keys: string[] | null) => {
      const w = waitFrom.current
      if (!w) return
      const at = (v: unknown, k: string) => (Array.isArray(v) ? (v as PtBlock[]).find((b) => b?._key === k) : undefined)
      waitFrom.current = keys === null || !Array.isArray(w.value) ? null : {value: (w.value as PtBlock[]).map((b) => (keys.includes(b?._key ?? '') ? (at(known.current, b._key!) ?? b) : b))}
    }
    if (fine && !shifted && (fine.length * 2 <= next!.length || fine.every((p) => p.edits))) {
      took(fine.map((p) => p.key))
      for (const p of fine) {
        sentAt.current.set(p.key, ++seq.current)
        sentWhen.current.set(p.key, Date.now())
        for (const e of p.edits ?? []) {
          const at = `[_key=="${p.key}"]${e.path}`
          if (theirsIn(p.key, at, e.path, e.value)) continue
          sentAt.current.set(at, seq.current)
          // A list (rows, a row's cells, a cell's blocks): onto the list as it is held now,
          // so the cells this editor did not touch go as they are there (freshItems).
          const was = Array.isArray(e.value) ? getPath({v: p.was}, `v${e.path}`) : undefined
          const list = e.value as unknown[]
          editPath!(`${id}${at}`, Array.isArray(was) ? (now: unknown) => freshItems(was, list, now, (x) => theirsIn(p.key, `${at}[_key=="${x._key}"]`, `${e.path}[_key=="${x._key}"]`, x)) : e.value)
        }
        // Another editor's words in the block meanwhile go into it as text (lib/pt-merge.ts).
        const from = Array.isArray(base) ? (base as PtBlock[]).find((b) => b?._key === p.key) : undefined
        let sent: unknown = p.block
        if (!p.edits) editPath!(keyedPath(id, p.key), from ? (now: unknown) => (sent = mergeBlock(from, p.block, now) ?? p.block) : p.block)
        if (sent !== p.block) saved = next!.map((b) => (b._key === p.key ? sent : b))
      }
    }
    // The field whole (a block came, went or moved): onto the blocks as they are held now, so
    // a block this editor did not touch goes as it is there, another editor's newest words in
    // it (freshItems; sent as this editor last drew it, their keys typed since were undone).
    else if (editPath && (next || history)) {
      took(null)
      if (history) held.current = [] // The whole field merge will bring in these edits.
      editPath(id, (now: unknown) => {
        // The inverse of the paste is measured from the paste itself. The editor's own
        // undo value can already have lost words that landed in a block it removed.
        saved = history ? history.apply(now) : freshItems(base, next ?? [], now, (b) => theirs(b._key as string, b))
        return saved
      })
    } else onChange(next)
    // The span texts this change made are accounted for. Not a span another editor's patch
    // still waits for (held until this editor's typing pauses): it stays at their text, or
    // their next patch was made from what the editor draws now and put the waiting one's words in twice.
    const had = new Map(spanTexts(prior))
    // Their text held for a span this change rewrote (a paste that split its block): made on
    // the span as it was, put on it now it lands on the wrong letters. The save merged it in
    // (from the document as held), and show() puts that on the screen.
    // Not for a change that goes through onChange (no merge brings their words back there).
    const rewrote = new Set(editPath ? spanTexts(next).flatMap(([at, t]) => (had.get(at) !== t ? [at] : [])) : [])
    held.current = held.current.filter((p) => p.type !== 'diffMatchPatch' || !rewrote.has(spanKeys(p)))
    const waiting = new Set(held.current.flatMap((p) => (p.type === 'diffMatchPatch' ? [spanKeys(p)] : [])))
    for (const [at, t] of spanTexts(next)) if (had.get(at) !== t && !waiting.has(at)) text.current.set(at, t)
    // Measured from the texts just accounted for: from older ones, their words went in twice.
    show(next, saved, history ? new Map(spanTexts(next)) : text.current)
    release.current()
  }
  const typing = useRef(0)
  const held = useRef<RemotePatch[]>([])
  // Since when this editor has changes the editor has not emitted yet (its `mutation` comes
  // up to a second after a paste). Another editor's frames wait for them, not made into
  // patches yet (`waitFrom`: the value before the first that waited). Given before, the
  // screen's split block took them on the wrong letters while `drawn` took them as made, and
  // the save measured from that put back the letters they had taken out (task-ab6d751fa53fbda5).
  // Made into patches only once it is emitted, against the screen then: made at once and held,
  // they put in again a block the save's merge had put on the screen (task-30946f2255a30d93).
  const unsent = useRef(0)
  const waitFrom = useRef<{value: unknown} | null>(null)
  const bring = useRef((_from: unknown, _to: unknown) => {})
  const waitsForMine = () => waitsForMineSince(unsent.current)
  const releaseTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const release = useRef(() => {})
  release.current = () => {
    clearTimeout(releaseTimer.current)
    if (waitsForMine()) {
      if (held.current.length || waitFrom.current) releaseTimer.current = setTimeout(() => release.current(), unsent.current + MINE_WAIT_MS - Date.now())
      return
    }
    const waited = waitFrom.current
    waitFrom.current = null
    if (waited) bring.current(waited.value, known.current)
    if (!held.current.length) return
    // Their text alone waits while this editor is typing a word (flushText); the rest goes now.
    if (held.current.every((p) => p.type === 'diffMatchPatch')) flushText.current()
    else give(held.current.splice(0), known.current)
  }
  useEffect(() => () => clearTimeout(releaseTimer.current), [])
  const give = (patches: RemotePatch[], snapshot: unknown) => {
    const {value, selection} = editor.getSnapshot().context
    editor.send({type: 'patches', patches: patches as never, snapshot: snapshot as never})
    drawn.current = withRemote(drawn.current, patches, true)
    if (focused.current && selection && isCollapsed(selection) && patches.some((p) => p.type === 'insert' && p.path.length === 1)) {
      const at = caretAfterSplit(value, editor.getSnapshot().context.value, selection.focus)
      if (at) editor.send({type: 'select', at: {anchor: at, focus: at}})
    }
  }
  // What a save merged in of another editor's (lib/pt-merge.ts: their words in a block this
  // editor changed too) goes onto the screen at once, as their live edits do: left for the
  // answer to bring, a block this editor changed itself kept its own copy until it lost focus.
  const show = (next: unknown, sent: unknown, seen = text.current) => {
    if (!Array.isArray(sent) || equal(sent, next)) return
    const patches = remoteBlockPatches(next, sent, editor.getSnapshot().context.value ?? [], [], new Set(), seen)
    if (seen !== text.current) for (const [at, t] of seen) text.current.set(at, t)
    for (const p of patches) if (typeof p.path.at(-1) === 'object' && (p.type === 'set' || p.type === 'insert')) remember(p.type === 'set' ? [p.value] : p.items, p.path.slice(0, -1))
    mine.current = [...mine.current.slice(-19), sent]
    last.current = sent
    if (!patches.length) return
    give(patches, sent)
    before.current = withRemote(before.current, patches, true)
  }
  const flushText = useRef(() => {})
  flushText.current = () => {
    clearTimeout(flushTimer.current)
    const wait = typing.current + WORD_PAUSE_MS - Date.now()
    if (wait > 0) flushTimer.current = setTimeout(() => flushText.current(), wait)
    else if (held.current.length && !waitsForMine()) give(held.current.splice(0), known.current)
  }
  const flushTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(flushTimer.current), [])
  // A block saved by its key that another editor removed meanwhile (the key found no item):
  // the whole field again, as this editor has it, so no keystroke in it is lost.
  // Merged onto the field as held now, measured from what this screen's blocks were made on
  // (keptFrom): sent as it was, another editor's paste that split the block meanwhile was
  // undone, its first piece lost and the rest twice (task-30946f2255a30d93).
  const resend = useRef(() => {})
  const keptFrom = useRef<KeptFrom>(new Map())
  resend.current = () => {
    const next = last.current
    mine.current = [...mine.current.slice(-19), next ?? []]
    if (!editPath || !Array.isArray(next)) return onChange(next)
    const from = keptBase(known.current, keptFrom.current)
    let sent: unknown = next
    editPath(id, (now: unknown) => (sent = freshItems(from, next, now, (b) => theirs(b._key as string, b))))
    // What the merge took in of theirs goes onto this screen at once, as a save's does.
    show(next, sent)
  }
  useEffect(() => (docId && editPath ? onKeyedMiss(docId, id, () => resend.current()) : undefined), [docId, editPath, id])
  // Another editor's blocks while this one has the focus (without it the input remounts on
  // them): patches the editor merges in, caret and typing kept, as Sanity's live edits.
  // A block this editor is typing in keeps its own version (remoteBlockPatches).
  useEffect(() => {
    const prev = known.current
    known.current = incoming
    for (const b of Array.isArray(incoming) ? (incoming as PtBlock[]) : [])
      if (typeof b?._key === 'string') fromServer.current.set(b._key, [...(fromServer.current.get(b._key) ?? []).slice(-7), {block: b, at: ++seq.current}])
    if (!focused.current) return void (waitFrom.current = null)
    if (equal(prev ?? [], incoming ?? []) || mine.current.some((v) => equal(v, incoming ?? []))) return
    if (waitsForMine()) return void ((waitFrom.current ??= {value: prev}), release.current())
    const waited = waitFrom.current
    waitFrom.current = null
    bring.current(waited ? waited.value : prev, incoming)
  }, [incoming, editor, focused, mine, stored])
  // Their change from `prev` to `incoming` (the server's value), onto the screen as it is now.
  bring.current = (prev: unknown, incoming: unknown) => {
    // Sent in the last 10 s: maybe not landed yet, kept (a removal then answers that save).
    const recent = new Set([...sentWhen.current].filter(([, at]) => Date.now() - at < 10_000).map(([k]) => k))
    const echo = (at: string, t: string) => wrote.current.some((w) => w.at === at && w.text === t && Date.now() - w.when < 10_000)
    const patches = remoteBlockPatches(prev ?? [], incoming ?? [], editor.getSnapshot().context.value ?? [], mine.current, recent, text.current, echo)
    noteKept(keptFrom.current, prev, incoming, editor.getSnapshot().context.value ?? [], patches)
    // A block it kept for a save that has landed since is asked again then (settledRemovals):
    // kept for good, a join's words showed twice on this screen and went back with its next save.
    const inList = (l: unknown, k: string) => Array.isArray(l) && l.some((b) => (b as PtBlock)?._key === k)
    const kept = [...recent].filter((k) => inList(prev, k) && !inList(incoming, k))
    if (kept.length && docId)
      void whenSaved(docId).then(() => {
        const gone = settledRemovals(getPath(qc.getQueryData(['doc', docId]), id), editor.getSnapshot().context.value ?? [], mine.current, kept)
        if (!gone.length) return
        give(gone, known.current)
        last.current = withRemote(last.current, gone)
      })
    for (const p of patches) if (typeof p.path.at(-1) === 'object' && (p.type === 'set' || p.type === 'insert')) remember(p.type === 'set' ? [p.value] : p.items, p.path.slice(0, -1))
    if (!patches.length) return
    // Their text alone waits while this editor is typing a word: put in mid-word it splits
    // this editor's undo step there (the editor merges letters into one step only while each
    // lands right after the last). Anything else goes now, with what waited before it, unless
    // this editor's own change is not emitted yet (release).
    held.current.push(...patches)
    // The next save is measured from the last one with their blocks in: they are not sent back
    // as this editor's own, and its typing not emitted yet still goes.
    last.current = withRemote(last.current, patches)
    release.current()
  }
  return <EventListenerPlugin on={on} />
}

type ToolbarProps = {id: string; field: Field; stored: PtBlock[]; schemas: SchemaLike[]; openRef: OpenRef; ready: boolean; tables: boolean}

function Toolbar({id, field, stored, schemas, openRef, ready, tables}: ToolbarProps) {
  const t = useT()
  const editor = useEditor()
  const vocab = useMemo(() => declaredVocabulary(field), [field])
  const annotations = useMemo(() => offeredAnnotations(field, stored), [field, stored])
  const style = useEditorSelector(editor, getActiveStyle)
  const styles = vocab.styles
  // One Tab stop, as Sanity's toolbar (and the canvas body's): the arrows, Home and End move
  // between its enabled tools, and the tool last used keeps the stop.
  const bar = useRef<HTMLFieldSetElement>(null)
  const at = useRef(0)
  const tools = () => [...(bar.current?.querySelectorAll<HTMLButtonElement>('button.body-style, button.body-tool, button.body-insert') ?? [])].filter((b) => !b.disabled && !b.closest('[role="menu"]'))
  const roveTo = (list: HTMLButtonElement[], i: number) => {
    at.current = i
    list.forEach((b, j) => (b.tabIndex = j === i ? 0 : -1))
  }
  useEffect(() => {
    const list = tools()
    if (list.length) roveTo(list, Math.min(at.current, list.length - 1))
  })
  const rove = (e: React.KeyboardEvent) => {
    const list = tools()
    const i = list.indexOf(e.target as HTMLButtonElement)
    const next = i < 0 ? -1 : ({ArrowRight: (i + 1) % list.length, ArrowLeft: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1} as Record<string, number>)[e.key] ?? -1
    if (next < 0) return
    e.preventDefault()
    roveTo(list, next)
    list[next]!.focus()
  }
  const focused = (e: React.FocusEvent) => {
    const list = tools()
    const i = list.indexOf(e.target as HTMLButtonElement)
    if (i >= 0) roveTo(list, i)
  }
  return (
    <fieldset
      ref={bar}
      className="body-toolbar pt-toolbar"
      role="toolbar"
      aria-label={t('Formatting')}
      disabled={!ready}
      onMouseDown={(e) => e.currentTarget.contains(e.target as Node) && (e.target as HTMLElement).tagName !== 'SELECT' && e.preventDefault()}
      onKeyDown={rove}
      onFocus={focused}
    >
      {styles.length > 1 && <StyleMenu styles={styles} style={style} />}
      {styles.length > 1 && vocab.decorators.length > 0 && <span className="body-toolbar-sep" />}
      {vocab.decorators.map((d) => (
        <MarkButton key={d.name} name={d.name} label={d.title ?? (MARKS[d.name] ? t(MARKS[d.name][0]) : d.name)} icon={MARKS[d.name]?.[1]} />
      ))}
      {vocab.lists.length > 0 && <span className="body-toolbar-sep" />}
      {vocab.lists.map((l) => (
        <ListButton key={l.name} name={l.name} label={l.title ?? (LISTS[l.name] ? t(LISTS[l.name][0]) : l.name)} icon={LISTS[l.name]?.[1]} />
      ))}
      {annotations.length > 0 && <span className="body-toolbar-sep" />}
      {annotations.map((a) => (
        <AnnotationButton key={a.name} id={id} name={a.name} field={field} stored={stored} schemas={schemas} openRef={openRef} />
      ))}
      <InsertMenu field={field} schemas={schemas} tables={tables} />
    </fieldset>
  )
}

/**
 * The block style, as Sanity's (and the canvas body's): a button with the caret's style and
 * a menu drawing each style as it looks. The button takes focus (the editor keeps its
 * selection), so the menu returns focus to it; a pick puts the caret back in the text.
 */
function StyleMenu({styles, style}: {styles: {name: string; title?: string}[]; style: string | undefined}) {
  const t = useT()
  const editor = useEditor()
  const [open, setOpen] = useState(false)
  const label = (s: {name: string; title?: string}) => s.title ?? t(STYLE_LABEL[s.name] ?? s.name)
  const current = styles.find((s) => s.name === style)
  const pick = (name: string) => {
    setOpen(false)
    if (name !== style) editor.send({type: 'style.toggle', style: name})
    editor.send({type: 'focus'})
  }
  return (
    <div className="menu-wrap body-style-wrap" onMouseDown={(e) => e.stopPropagation()} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button type="button" className="body-style" aria-haspopup="menu" aria-expanded={open} data-tip={t('Block style')} data-tip-side="top" onClick={() => setOpen((o) => !o)}>
        <span>{current ? label(current) : t('No style')}</span>
        <ChevronDown />
      </button>
      {open && (
        <MenuPopover onClose={() => setOpen(false)} aria-label={t('Block style')}>
          {styles.map((s) => (
            <button key={s.name} type="button" role="menuitemradio" aria-checked={s.name === style} className={`menu-item body-style-${s.name}`} onClick={() => pick(s.name)}>
              {label(s)}
            </button>
          ))}
        </MenuPopover>
      )}
    </div>
  )
}

type Tool = {name: string; title?: string; kind: ObjectKind}

/**
 * Insert: a named button per declared custom block and inline object type, with its icon,
 * as Sanity's toolbar (and the canvas body's). A pick puts a new one in, a custom block
 * after the caret's block and an inline object at the caret, with its `_type` and a new
 * 12-hex `_key`, and opens it to fill in. An inline object needs the caret in text.
 */
function InsertMenu({field, schemas, tables}: {field: Field; schemas: SchemaLike[]; tables: boolean}) {
  const t = useT()
  const editor = useEditor()
  const edit = useContext(EditObject)
  const inText = !!useEditorSelector(editor, getFocusTextBlock)
  const [open, setOpen] = useState(false)
  const {blocks, inline} = useMemo(() => insertable(field, tables), [field, tables])
  const tools = useMemo<Tool[]>(() => [...blocks.map((b) => ({...b, kind: 'block' as const})), ...inline.map((i) => ({...i, kind: 'inline' as const}))], [blocks, inline])
  // A table goes in whole and takes the caret (PtTable): it has no dialog.
  const isTable = (x: {kind: ObjectKind; name: string}) => tables && x.kind === 'block' && x.name === 'table'
  // Sanity's fold: the inserts that don't fit the bar's end go behind Show more. Widths are
  // read with everything shown and kept per insert (as the canvas body's toolbar).
  const group = useRef<HTMLDivElement>(null)
  const widths = useRef(new Map<string, number>())
  const [folded, setFolded] = useState(0)
  const keys = tools.map((x) => `${x.kind}:${x.name}`).join()
  useLayoutEffect(() => setFolded(0), [keys])
  useLayoutEffect(() => {
    const el = group.current
    if (!el) return
    const fit = () => {
      for (const b of el.querySelectorAll<HTMLElement>('[data-tool]')) widths.current.set(b.dataset.tool!, b.offsetWidth + 4)
      const width = (n: number) => tools.slice(0, n).reduce((sum, x) => sum + (widths.current.get(`${x.kind}:${x.name}`) ?? 80), 0) - 4
      let fits = tools.length
      while (fits > 0 && width(fits) + (fits < tools.length ? 4 + 25 : 0) > el.clientWidth) fits--
      setFolded((f) => (f === tools.length - fits ? f : tools.length - fits))
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(el)
    return () => watch.disconnect()
  }, [keys, folded, tools])
  if (!tools.length) return null
  const insert = (kind: ObjectKind, name: string) => {
    setOpen(false)
    if (isTable({kind, name})) return insertTable(editor)
    const _key = newKey()
    // After the caret's block, never splitting its text.
    const outer = outerBlock(editor)
    if (kind === 'block') editor.send({type: 'insert.block', block: {_type: name, _key}, placement: 'after', select: 'none', ...(outer && {at: outer})})
    else editor.send({type: 'insert.child', child: {_type: name, _key}})
    // Where it landed: by its key.
    for (const b of (editor.getSnapshot().context.value ?? []) as PtBlock[]) {
      if (kind === 'block' && b._key === _key) return edit?.({kind, node: b as Obj, path: [{_key}]})
      const child = kind === 'inline' && Array.isArray(b.children) ? (b.children as Obj[]).find((c) => c._key === _key) : undefined
      if (child) return edit?.({kind, node: child, path: [{_key: b._key}, 'children', {_key}]})
    }
  }
  const title = (kind: ObjectKind, n: {name: string; title?: string}) => n.title ?? (isTable({kind, name: n.name}) && !schemas.some((s) => s.name === 'table' && s.kind === 'object') ? t('Table') : objectTitle(field, kind, n.name, schemas))
  const icon = (x: Tool) => (isTable(x) ? <TableIcon /> : x.kind === 'block' && codeBlockOptions(field, x.name) ? <CodeIcon /> : x.kind === 'block' ? <BlockIcon /> : <InlineIcon />)
  const label = (x: Tool) => t(x.kind === 'block' ? 'Insert {typeName} (block)' : 'Insert {typeName} (inline)', {typeName: title(x.kind, x)})
  // Sanity's: a deprecated type stays, disabled, its reason the tooltip (lib/deprecated.ts).
  const reason = (x: Tool) => ptDeprecated(field, x.kind, x.name)
  const pick = (x: Tool) => reason(x) === undefined && insert(x.kind, x.name)
  const shown = tools.slice(0, tools.length - folded)
  const rest = tools.slice(tools.length - folded)
  return (
    <>
      <span className="body-toolbar-sep" />
      <div ref={group} className="body-tool-group pt-insert-group">
        {shown.map((x) => (
          <button key={`${x.kind}:${x.name}`} type="button" className="body-insert" data-tool={`${x.kind}:${x.name}`} aria-label={label(x)} disabled={x.kind === 'inline' && !inText} {...insertItemProps(reason(x))} onClick={() => pick(x)}>
            {icon(x)}
            <span>{title(x.kind, x)}</span>
          </button>
        ))}
        {rest.length > 0 && (
          // The button takes focus, as the canvas toolbar's does, so the menu returns it there; the editor keeps its selection.
          <div className="menu-wrap body-more-wrap" onMouseDown={(e) => e.stopPropagation()} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
            <button type="button" className="icon-btn body-tool" aria-label={t('Show more')} data-tip={t('Show more')} data-tip-side="top" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              <Ellipsis />
            </button>
            {open && (
              <MenuPopover centered onClose={() => setOpen(false)}>
                {rest.map((x) => (
                  <button key={`${x.kind}:${x.name}`} type="button" role="menuitem" className="menu-item body-more-item" disabled={x.kind === 'inline' && !inText} {...insertItemProps(reason(x))} onClick={() => pick(x)}>
                    {icon(x)}
                    <span>{title(x.kind, x)}</span>
                  </button>
                ))}
              </MenuPopover>
            )}
          </div>
        )}
      </div>
    </>
  )
}

/** A custom block's or inline object's fields: what changed sets on it, an emptied field goes. */
function ObjectDialog({id, blockPath, saveRef, readOnly, edit, field, stored, schemas, openRef, onClose}: {id: string; blockPath?: string; saveRef: Ref<() => boolean>; readOnly?: boolean; edit: ObjectEdit; field: Field; stored: PtBlock[]; schemas: SchemaLike[]; openRef: OpenRef; onClose: () => void}) {
  const t = useT()
  const editor = useEditor()
  const {kind, node, path} = edit
  const title = objectTitle(field, kind, node._type, schemas)
  // An image block: Sanity's image input on the block itself (upload, select, hotspot and crop).
  // A code block: the code editor on the block itself (components/CodeInput.tsx), not its four fields.
  // Paste walks a block the same way (lib/paste-locked.ts).
  const {fields, whole} = useMemo(() => dialogFields(field, kind, node._type, stored, schemas, title), [title, field, kind, node._type, stored, schemas])
  const image = whole === 'image'
  const isCode = whole === 'code'
  // Steady while the dialog is open: a new request has the dialog focus its first field again,
  // which took the caret out of the code editor mid-word whenever this input re-rendered.
  // An address the link input would refuse: the dialog asked again on what was typed, the field named.
  const [retry, setRetry] = useState<{value: Record<string, unknown>; field: string} | null>(null)
  const request = useMemo((): BlockObjectRequest => {
    const {_key: _k, ...own} = node
    const value = (image ? {type: 'image', image: own} : isCode ? {type: 'code', code: own} : retry ? {...node, ...retry.value} : node) as unknown as BlockObjectRequest['value']
    return {type: node._type, title, inline: kind === 'inline', fields, value, error: retry ? {field: retry.field, message: (t) => t('Use a web, mail or phone address (https:, mailto:, tel:) or a path.')} : null}
  }, [node, title, kind, fields, image, isCode, retry])
  const save = (value: Record<string, unknown> | null) => {
    if (!value || readOnly) return true
    const names = image || isCode ? [] : withNamedTypes(fields, schemas)
    const refused = !image && !isCode ? refusedUrl(value, names) : null
    if (refused !== null) {
      setRetry({value, field: topField(refused)})
      return false
    }
    const next = image ? {...(value.image as Obj | undefined), _key: node._key, _type: 'image'} : isCode ? {...(value.code as Obj | undefined), _key: node._key, _type: node._type} : storedShape(fields, annotationHref(value, names) ?? value, node)
    const {set, unset} = objectChanges(node, next)
    const at = path as never
    if (Object.keys(set).length) editor.send(kind === 'block' ? {type: 'block.set', at, props: set} : {type: 'child.set', at, props: set})
    if (unset.length) editor.send(kind === 'block' ? {type: 'block.unset', at, props: unset} : {type: 'child.unset', at, props: unset})
    return true
  }
  const done = (value: Record<string, unknown> | null) => {
    if (!save(value)) return
    onClose()
    editor.send({type: 'focus'})
  }
  // An inline object's dialog removes it too, as its popover does.
  const remove = () => {
    onClose()
    editor.send({type: 'delete.child', at: path as never})
    editor.send({type: 'focus'})
  }
  const configPath = `${id}.${node._type}`
  return <BlockObjectDialog key={retry ? JSON.stringify(retry.value) : undefined} request={request} path={blockPath ?? configPath} dialogId={blockPath} configPath={configPath} readOnly={readOnly} saveBeforeJump={blockPath ? {ref: saveRef, save} : undefined} openRef={openRef} onDone={done} onRemove={kind === 'inline' && !readOnly ? remove : undefined} removeLabel={t('Remove object')} />
}

/** A dialog's address fields: its url fields (`href` is always one, lib/link-href.ts). */
/** The dialog field a refused address's path (`cta.link.url`, `links[1]`) sits in: the one its error names. */
const topField = (path: string) => path.split(/[.[]/)[0]!
/** The url fields of the annotation, inline or block object type `type` the field has, whatever their names. */
const urlFieldNames = (field: Field, type: string, stored: PtBlock[], schemas: SchemaLike[]) => {
  const byName = new Map<string, Field>()
  for (const kind of ['annotation', 'inline', 'block'] as const) for (const f of objectFields(field, kind, type, stored, schemas)) if (!byName.has(f.name)) byName.set(f.name, f)
  return withNamedTypes([...byName.values()], schemas)
}
/** Fields whose object type is a named schema type (`namedType`, or a member `{type: 'source'}`) with that type's fields filled in, a few levels deep. */
function withNamedTypes(fields: Field[], schemas: SchemaLike[], depth = 0): Field[] {
  if (depth > 6) return fields
  const fill = (f: Field): Field => {
    const named = !f.fields?.length ? schemas.find((s) => s.kind === 'object' && (s.name === f.namedType || s.name === f.type)) : undefined
    const own = (named?.fields as Field[] | undefined) ?? f.fields
    const of = f.of as Field | Field[] | undefined
    return {...f, ...(own && {fields: withNamedTypes(own, schemas, depth + 1)}), ...(of && {of: (Array.isArray(of) ? withNamedTypes(of, schemas, depth + 1) : withNamedTypes([of], schemas, depth + 1)[0]) as Field})}
  }
  return fields.map(fill)
}

type Selection = NonNullable<ReturnType<ReturnType<typeof useEditor>['getSnapshot']>['context']['selection']>
type Markdef = Record<string, unknown> & {_key: string; _type: string}
type AnnotationEdit = {request: BlockObjectRequest; at: Selection; def?: Markdef; blockPath?: unknown[]; markDefs?: Markdef[]}

/**
 * One annotation type's button. With text selected it adds one: a dialog of its fields,
 * and the annotation goes on when the dialog closes with something filled in. With the
 * caret in one it opens that one: what is changed there sets that markDef only, and
 * Remove takes the annotation off its text.
 */
function AnnotationButton({id, name, field, stored, schemas, openRef}: {id: string; name: string; field: Field; stored: PtBlock[]; schemas: SchemaLike[]; openRef: OpenRef}) {
  const t = useT()
  const editor = useEditor()
  const active = useEditorSelector(editor, isActiveAnnotation(name))
  const expanded = useEditorSelector(editor, isSelectionExpanded)
  const [edit, setEdit] = useState<AnnotationEdit | null>(null)
  const title = objectTitle(field, 'annotation', name)
  const label = active ? t('Edit {name}', {name: title}) : title
  const open = () => {
    const snap = editor.getSnapshot()
    const at = snap.context.selection
    if (!at) return
    const fields = objectFields(field, 'annotation', name, stored, schemas)
    const base = {type: name, title, inline: true, fields, error: null}
    if (active) {
      const def = getActiveAnnotations(snap).find((a) => a._type === name) as Markdef | undefined
      const block = getFocusTextBlock(snap)
      if (!def || !block) return
      setEdit({request: {...base, value: def as unknown as BlockObjectRequest['value']}, at, def, blockPath: block.path, markDefs: (block.node.markDefs ?? []) as Markdef[]})
    } else if (expanded) setEdit({request: {...base, value: {_type: name} as unknown as BlockObjectRequest['value']}, at})
  }
  const done = (value: Record<string, unknown> | null) => {
    const e = edit
    setEdit(null)
    if (!e || !value) return editor.send({type: 'focus'})
    // An address the link input would refuse (javascript:, data:), in href or any url field, is never stored:
    // the dialog stays open on what was typed, the field named.
    const names = withNamedTypes(e.request.fields, schemas)
    const refused = refusedUrl(value, names)
    const checked = refused === null ? annotationHref(value, names) : null
    if (!checked) {
      return setEdit({...e, request: {...e.request, value: {...(e.request.value as object), ...value} as BlockObjectRequest['value'], error: {field: refused && topField(refused), message: (t) => t('Use a web, mail or phone address (https:, mailto:, tel:) or a path.')}}})
    }
    const shaped = storedShape(e.request.fields, checked, e.def ?? {})
    if (e.def && e.blockPath && e.markDefs) {
      // This markDef only, whole: a field emptied in the dialog goes from it.
      const markDefs = e.markDefs.map((d) => (d._key === e.def!._key ? {...shaped, _key: d._key, _type: d._type} : d))
      editor.send({type: 'block.set', at: e.blockPath as never, props: {markDefs}})
    } else {
      const {_key: _k, _type: _t, ...fields} = shaped
      editor.send({type: 'annotation.add', annotation: {name, _key: newKey(), value: fields}, at: e.at})
    }
    editor.send({type: 'focus'})
  }
  const openers = useContext(AnnotationOpeners)
  useEffect(() => {
    openers?.set(name, open)
    return () => void openers?.delete(name)
  })
  const remove = () => {
    const e = edit
    setEdit(null)
    if (!e) return
    // A caret (not a range) takes the whole annotation off, as far as its text runs.
    editor.send({type: 'annotation.remove', annotation: {name}, at: {anchor: e.at.focus, focus: e.at.focus}})
    editor.send({type: 'focus'})
  }
  return (
    <>
      <button type="button" className="icon-btn body-tool" aria-label={label} data-tip={label} data-tip-side="top" aria-pressed={active} data-annotation={name} disabled={!active && !expanded} onClick={open}>
        {/link/i.test(name) ? <LinkIcon /> : <span className="pt-tool-text">{title}</span>}
      </button>
      {edit && (
        <BlockObjectDialog
          key={JSON.stringify(edit.request.value)}
          request={edit.request}
          path={`${id}.${name}`}
          openRef={openRef}
          onDone={done}
          onRemove={edit.def ? remove : undefined}
          removeLabel={t('Remove {name}', {name: title})}
        />
      )}
    </>
  )
}

/**
 * Sanity's popover over an annotation: with the caret in one (and the editor focused), its
 * title, Edit (the toolbar button's dialog) and Remove, centred 4 px above its text.
 */
function AnnotationPopover({field}: {field: Field}) {
  const t = useT()
  const editor = useEditor()
  const openers = useContext(AnnotationOpeners)
  const active = useEditorSelector(editor, getActiveAnnotations)
  const collapsed = useEditorSelector(editor, isSelectionCollapsed)
  const [focused, setFocused] = useState(false)
  const [at, setAt] = useState<{left: number; top: number} | null>(null)
  const ref = useRef<HTMLSpanElement>(null)
  const names = [...new Set(active.map((a) => a._type))]
  const show = focused && collapsed && names.length > 0
  useLayoutEffect(() => {
    const box = ref.current?.closest('.pt-input')
    const scroller = box?.querySelector('.pt-editable')
    if (!show || !box || !scroller) return setAt(null)
    // Over the annotation the caret is in, as the browser's selection has it.
    const place = () => {
      const node = getSelection()?.focusNode
      const mark = (node instanceof Element ? node : node?.parentElement)?.closest('.pt-annotation')
      if (!mark || !scroller.contains(mark)) return setAt(null)
      const r = mark.getBoundingClientRect()
      const view = scroller.getBoundingClientRect()
      const outer = box.getBoundingClientRect()
      setAt(r.bottom < view.top || r.top > view.bottom ? null : {left: r.left + r.width / 2 - outer.left, top: r.top - outer.top - 4})
    }
    place()
    scroller.addEventListener('scroll', place)
    return () => scroller.removeEventListener('scroll', place)
  }, [show, active])
  const remove = (name: string) => {
    const sel = editor.getSnapshot().context.selection
    // A caret takes the whole annotation off, as far as its text runs.
    if (sel) editor.send({type: 'annotation.remove', annotation: {name}, at: {anchor: sel.focus, focus: sel.focus}})
    editor.send({type: 'focus'})
  }
  return (
    <>
      <EventListenerPlugin on={(e) => (e.type === 'focused' ? setFocused(true) : e.type === 'blurred' && setFocused(false))} />
      <span ref={ref} hidden />
      {show && at && (
        // Its buttons keep the editor's focus (and so the popover) while clicked.
        <div className="pt-annotation-pop" style={{left: at.left, top: at.top}} onMouseDown={(e) => e.preventDefault()}>
          {names.map((name) => (
            <span key={name} className="pt-annotation-pop-row">
              <span className="pt-annotation-pop-title">{objectTitle(field, 'annotation', name)}</span>
              {openers?.has(name) && (
                <button type="button" className="icon-btn" aria-label={t('Edit annotation')} data-tip={t('Edit annotation')} data-tip-side="top" onClick={() => openers.get(name)?.()}>
                  <EditIcon />
                </button>
              )}
              <button type="button" className="icon-btn" aria-label={t('Remove annotation')} data-tip={t('Remove annotation')} data-tip-side="top" onClick={() => remove(name)}>
                <Trash />
              </button>
            </span>
          ))}
        </div>
      )}
    </>
  )
}

/**
 * Sanity's popover over an inline object: with it selected (a click on its chip, or the
 * arrows onto it) and the editor focused, its title, Edit object (its dialog) and Remove
 * object, centred 4 px above the chip. Which object: lib/pt-value.ts.
 */
function InlineObjectPopover({field, schemas}: {field: Field; schemas: SchemaLike[]}) {
  const t = useT()
  const editor = useEditor()
  const edit = useContext(EditObject)
  const selection = useEditorSelector(editor, (s) => s.context.selection)
  const value = useEditorSelector(editor, (s) => s.context.value)
  const picked = useMemo(() => selectedInlineObject(selection, value), [selection, value])
  const [focused, setFocused] = useState(false)
  const [at, setAt] = useState<{left: number; top: number} | null>(null)
  const ref = useRef<HTMLSpanElement>(null)
  const show = focused && !!picked && !!edit
  useLayoutEffect(() => {
    const box = ref.current?.closest('.pt-input')
    const scroller = box?.querySelector('.pt-editable')
    if (!show || !picked || !box || !scroller) return setAt(null)
    const place = () => {
      const chip = scroller.querySelector(`.pt-inline-object[data-key="${CSS.escape(picked.child)}"]`)
      if (!chip) return setAt(null)
      const r = chip.getBoundingClientRect()
      const view = scroller.getBoundingClientRect()
      const outer = box.getBoundingClientRect()
      setAt(r.bottom < view.top || r.top > view.bottom ? null : {left: r.left + r.width / 2 - outer.left, top: r.top - outer.top - 4})
    }
    place()
    scroller.addEventListener('scroll', place)
    return () => scroller.removeEventListener('scroll', place)
  }, [show, picked])
  const remove = () => {
    if (!picked) return
    editor.send({type: 'delete.child', at: picked.path as never})
    editor.send({type: 'focus'})
  }
  return (
    <>
      <EventListenerPlugin on={(e) => (e.type === 'focused' ? setFocused(true) : e.type === 'blurred' && setFocused(false))} />
      <span ref={ref} hidden />
      {show && picked && at && (
        // Its buttons keep the editor's focus (and so the popover) while clicked.
        <div className="pt-annotation-pop pt-inline-pop" style={{left: at.left, top: at.top}} onMouseDown={(e) => e.preventDefault()}>
          <span className="pt-annotation-pop-row">
            <span className="pt-annotation-pop-title">{objectTitle(field, 'inline', picked.node._type, schemas)}</span>
            <button type="button" className="icon-btn" aria-label={t('Edit object')} data-tip={t('Edit object')} data-tip-side="top" onClick={() => edit?.({kind: 'inline', node: picked.node, path: picked.path})}>
              <EditIcon />
            </button>
            <button type="button" className="icon-btn" aria-label={t('Remove object')} data-tip={t('Remove object')} data-tip-side="top" onClick={remove}>
              <Trash />
            </button>
          </span>
        </div>
      )}
    </>
  )
}

/** An image pasted into the text: its block's key, the key of the block it goes after, and whether it is on its way. */
type Pasted = {key: string; after: string | undefined; going: boolean}

/** The key of the text's own block a selection ends in, also when made backwards: with the caret in a table's cell, the table. */
const endBlock = (selection: EditorSelection | undefined) => {
  const end = selection && getSelectionEndPoint(selection).path[0]
  return isKeyedSegment(end) ? end._key : undefined
}

const imagesIn = (data: DataTransfer | null) => [...(data?.files ?? [])].filter((f) => f.type.startsWith('image/'))

/**
 * An image file pasted or dropped into the text, where the field takes image blocks, goes up and
 * comes back as an image block after the block with the caret (or under the pointer), as Sanity's
 * does. A table's cell takes text only: there it goes after the table, as Insert's (outerBlock).
 * Until then its progress is under the text, as an image field's, with Cancel. A failed upload says
 * so and puts nothing in, a cancelled one just puts nothing in. Other pastes and drops are the
 * editor's.
 */
function ImagePaste({field}: {field: Field}) {
  const t = useT()
  const editor = useEditor()
  const ref = useRef<HTMLSpanElement>(null)
  const [uploading, setUploading] = useState<{key: string; name: string; progress: number; stop: AbortController}[]>([])
  // The images pasted after a block since none was last on its way there, in the order they were pasted.
  const batch = useRef<Pasted[]>([])
  const takes = useMemo(() => insertable(field).blocks.some((b) => b.name === 'image'), [field])
  useEffect(() => {
    const text = ref.current?.closest('.pt-input')?.querySelector<HTMLElement>('.pt-editable')
    if (!takes || !text) return
    // After the last block of `at`, where the caret was when pasted, whatever it does while the file goes up.
    const take = (file: File, at: EditorSelection) => {
      const key = newKey()
      const stop = new AbortController()
      const mine: Pasted = {key, after: endBlock(at), going: true}
      const before = batch.current.filter((other) => other.after === mine.after)
      batch.current.push(mine)
      setUploading((all) => [...all, {key, name: file.name, progress: 0, stop}])
      uploadFile(file, (progress) => setUploading((all) => all.map((u) => (u.key === key ? {...u, progress} : u))), stop.signal)
        .then(
          (assetRef) => {
            // After the images pasted there before it that still stand there: they keep their order, and one moved away is not followed.
            const {value, selection} = editor.getSnapshot().context
            // Pasted before the editor knew of the caret: where it is now.
            const after = mine.after ?? endBlock(selection)
            let last = value.findIndex((block) => block._key === after)
            while (last >= 0 && before.some((other) => other.key === value[last + 1]?._key)) last++
            // Its block gone (-1): last in the text.
            const block = value.at(last)
            const point = block && {path: [{_key: block._key}], offset: 0}
            editor.send({type: 'insert.block', block: {_type: 'image', _key: key, asset: {_type: 'reference', _ref: assetRef}}, placement: 'after', select: 'none', ...(point && {at: {anchor: point, focus: point}})})
          },
          (err) => {
            if ((err as Error).name !== 'AbortError') toast({tone: 'critical', title: t('Upload failed'), description: uploadReason(err, t)})
          },
        )
        .finally(() => {
          setUploading((all) => all.filter((u) => u.key !== key))
          mine.going = false
          const there = (other: Pasted) => other.after === mine.after
          if (!batch.current.some((other) => there(other) && other.going)) batch.current = batch.current.filter((other) => !there(other))
        })
    }
    const paste = (e: ClipboardEvent) => {
      const files = imagesIn(e.clipboardData)
      if (!files.length) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const at = editor.getSnapshot().context.selection
      for (const file of files) take(file, at)
    }
    text.addEventListener('paste', paste, true)
    // A block dragged here, from this text or another, may bring its image's file along: that one is the editor's.
    const drop = defineBehavior({
      on: 'drag.drop',
      guard: ({event}) => {
        const data = event.originEvent.dataTransfer
        const files = data.types.includes('application/x-portable-text') ? [] : imagesIn(data)
        return files.length > 0 && files
      },
      actions: [({event}, files) => [effect(() => files.forEach((file) => take(file, event.position.selection)))]],
    })
    const undrop = editor.registerBehavior({behavior: drop})
    return () => (undrop(), text.removeEventListener('paste', paste, true))
  }, [takes, editor, t])
  return (
    // A press on Cancel leaves the caret in the text.
    <div onMouseDown={(e) => e.preventDefault()}>
      <span ref={ref} hidden />
      {uploading.map((u) => <UploadProgress key={u.key} name={u.name} progress={u.progress} onCancel={() => u.stop.abort()} />)}
    </div>
  )
}

function MarkButton({name, label, icon: Icon}: {name: string; label: string; icon?: () => ReactNode}) {
  const editor = useEditor()
  const active = useEditorSelector(editor, isActiveDecorator(name))
  return (
    <button type="button" className="icon-btn body-tool" aria-label={label} data-tip={label} data-tip-side="top" aria-pressed={active} onClick={() => (editor.send({type: 'decorator.toggle', decorator: name}), editor.send({type: 'focus'}))}>
      {Icon ? <Icon /> : <span className="pt-tool-text">{label}</span>}
    </button>
  )
}

function ListButton({name, label, icon: Icon}: {name: string; label: string; icon?: () => ReactNode}) {
  const editor = useEditor()
  const active = useEditorSelector(editor, isActiveListItem(name))
  return (
    <button type="button" className="icon-btn body-tool" aria-label={label} data-tip={label} data-tip-side="top" aria-pressed={active} onClick={() => (editor.send({type: 'list item.toggle', listItem: name}), editor.send({type: 'focus'}))}>
      {Icon ? <Icon /> : <span className="pt-tool-text">{label}</span>}
    </button>
  )
}
