import {createContext, lazy, memo, Suspense, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type CSSProperties, type DragEvent, type ReactElement, type ReactNode, type KeyboardEvent as ReactKeyboardEvent, type RefObject} from 'react'
import {MenuPopover} from './FocusScopes'
import {descId, fieldAria, problemId} from '../lib/field-aria'
import {booleanBox} from '../lib/boolean-box'
import {anyDocQuery, refId, refTypesOf, type Doc, type Field} from '../lib/data'
import {configRefFilter, refFilterOf, type GroqRefFilter, type RefFilter} from '../lib/ref-filter'
import {actions} from '../lib/array-options'
import {maxItems, maxRefusal} from '../lib/array-max'
import {useQueryClient} from '@tanstack/react-query'
import {usePaneNavigate} from './PaneLink'
import {alwaysHidden, alwaysReadOnly, canvasObjectsReadOnly, dependsOnDoc, fieldState, fieldsetShows} from '../lib/conditions'
import type {FreeformReadOnlyReason} from '../lib/form-lock'
import {SCHEMAS_NOT_LOADED} from '../lib/paste-locked'
import {pasteFieldWith} from '../lib/paste-reads'
import {setPath} from '../lib/paths'
import {useCurrentUser} from '../lib/person-source'
import {mapCaret} from '../lib/merge'
import {inlineDiffAt, textDiff} from '../lib/changes'
import {FieldClashCard} from './FieldClash'
import {markedAt, worst, type Level, type Problem} from '../lib/validation'
import {RefInput} from './RefInput'
import {ChevronDown, ResetCircle, ClipboardIcon, Copy, Ellipsis, ErrorOutline, Collapse, Expand, InfoOutline, ToggleArrowRight, WarningOutline} from './icons'
import {appends, copy, isEmpty, read, signature, transfer, type ClipField} from '../lib/clipboard'
import {toast} from './Toasts'
import {BlockPresence, FieldPresence} from './Presence'
import {FieldZone} from './FieldZone'
import {DateTimeInput, type DateOptions} from './DateTimeInput'
import {PrimitiveArrayInput, StringArrayInput, TagsInput} from './ArrayInputs'
import {ObjectArrayInput} from './ObjectArrayInput'
import {choiceOptions, isObjectMembers, isReferenceMembers, membersOf, mergedReference, primitiveEditor, toggleChoice, type Choice} from '../lib/array-members'
import {RefArrayInput} from './RefArrayInput'
import {ColorInput, LocalizedTextInput, ReadOnlyJson, SourceView} from './NativeInputs'
import {CodelistInput} from './CodelistInput'
import {CodeField} from './CodeField'
import {isCodeField} from '../lib/code-input'
import {TableInput} from './TableInput'
import {isTableField} from '../lib/table-input'
import {FieldComments} from './Comments'
import {useStaticCommentHighlights} from './InlineComments'
import {InvalidValueCard, KeysAlert, RichTextCard, UnknownFields, UnsupportedAssetCard} from './BrokenValues'
import {invalidValue, keyProblem, richTextProblem, sanityPortableText, unknownObjectFields, unsupportedAsset} from '../lib/broken'
import {equal, isOneLine, isPortableTextField, type PtBlock} from '../lib/pt-value'
import {FileInput, ImageInput, PortableDocEditor} from './DocEditors'
import {carriesFiles} from './FileBox'
import {BodyToolbar} from './BodyToolbar'
import type {Block as PortableBlock} from '@portable-doc/react'
import {PortableDocPreview} from './PortableDocPreview'
import {keptFor} from '../lib/kept-words'
import {slugify} from '../lib/slug'
import {slugSource, slugWrite} from '../lib/slug-shape'
import {decimalSeparator, formatNumber, parseNumber, typingNumber} from '../lib/number'
import {modKey, useTip} from './Tip'
import {intlTag, t as tBrowser, useLocale, useT} from '../lib/i18n'
import {hasList, listLayout, listOptions, type OptionIcon} from '../lib/list-options'
import {DeskIcon} from './DeskIcon'
import studio from '../studio.config'
import {inputFor} from '../lib/plugins'

// Field rendering for the document form: one component per Barkpark field type.
// S4a: the editor's bundle loads with the first Portable Text field.
const PortableTextInput = lazy(() => import('./PortableTextInput'))

/** The editor runs in the browser only (it reads the DOM as it renders); its text shows until then. */
function PortableTextField(props: {id: string; field: Field; value: PtBlock[] | undefined; onChange: (v: unknown) => void; readOnly?: boolean; openRef: OpenRef}) {
  const [client, setClient] = useState(false)
  useEffect(() => setClient(true), [])
  const atRest = <PortableTextAtRest field={props.field} value={props.value} />
  return client ? <Suspense fallback={atRest}><PortableTextInput {...props} /></Suspense> : atRest
}

/** Portable Text as its text, read-only, while the editor loads. */
function PortableTextAtRest({field, value}: {field: Field; value: unknown}) {
  const lines = sanityPortableText(field, value)?.lines ?? []
  return (
    <div className="pt-input" data-loading="" data-one-line={isOneLine(field) || undefined}>
      <div className="pt-editable">
        {lines.map((line, i) => (
          <p key={i} className="pt-block" data-style={line.style}>
            {line.style === 'object' ? <code>{line.text}</code> : line.text}
          </p>
        ))}
      </div>
    </div>
  )
}

// Inputs carry id=<field path>, like Sanity's, so the e2e rig drives both studios the same way.

export type OpenRef = (type: string, id: string, parentRefPath: string) => {href: string; selected: boolean; active: boolean}

type FieldProps = {field: Field; path: string; value: unknown; openRef: OpenRef; onChange: (v: unknown) => void; readOnly?: boolean}

export const ProblemsContext = createContext<Problem[]>([])
/**
 * task-96c28256661a6179: the form's problems as a field draws them (its mark, `data-invalid`, an
 * input's `invalid`), the one door to them. Read problems here, never from ProblemsContext itself.
 */
export const useProblems = (): Problem[] => useContext(ProblemsContext)
/**
 * J13/J14: which collapsible objects are open (Sanity's `options.collapsible` /
 * `collapsed`). The pane owns it, so a validation click can open the way to a field.
 */
export const OpenObjectsContext = createContext<{isOpen: (path: string, byDefault: boolean) => boolean; toggle: (path: string, open: boolean) => void} | null>(null)
/** Writes one value at a dotted path ("seo.metaTitle"), so a subfield edit sends only that path. */
export const EditPathContext = createContext<((path: string, value: unknown) => void) | null>(null)
/**
 * J15: top-level fields the draft changed since publish, and how to open Review changes.
 * J68: `inline` (Sanity's "Inline changes") also shows a changed text field's diff
 * against `published` in place.
 */
export const ChangesContext = createContext<{changed: Set<string>; review: () => void; inline?: boolean; published?: Record<string, unknown> | null} | null>(null)
/** The doc being edited, for inputs that read a sibling field (slug's source,
 *  conditional fields). The doc changes on every keystroke; the context holds a store that
 *  doesn't, so a keystroke no longer has React walk the whole form for the two readers (a
 *  200-field, 200-row form: ~5 ms a key at 4x CPU). Read it with useDocSelect. */
type DocStore = {doc: Doc | null; subs: Set<() => void>}
const DocContext = createContext<DocStore>({doc: null, subs: new Set()})
export function DocProvider({doc, children}: {doc: Doc | null; children: ReactNode}) {
  const [store] = useState<DocStore>(() => ({doc, subs: new Set()}))
  // Set while rendering, so a reader rendering in this pass sees it; the readers that don't
  // render (memo) hear it once committed.
  store.doc = doc
  useLayoutEffect(() => store.subs.forEach((f) => f()), [store, doc])
  return <DocContext.Provider value={store}>{children}</DocContext.Provider>
}
/** What `select` picks from the doc being edited; re-renders only when that changes (compared with Object.is). */
export function useDocSelect<T>(select: (doc: Doc | null) => T): T {
  const store = useContext(DocContext)
  const subscribe = useCallback((f: () => void) => (store.subs.add(f), () => void store.subs.delete(f)), [store])
  const snapshot = () => select(store.doc)
  // The same on the server: the form renders there too (a missing one threw, and the pane fell back to the browser).
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}
/** The object or array item the fields inside it belong to (a condition's `scope: "parent"`). */
export const ParentContext = createContext<Record<string, unknown> | undefined>(undefined)
/** Rich-text block conditions and inputs are configured by type; field IDs use the block key. */
export const FieldConfigPathContext = createContext<(path: string) => string>((path) => path)
import {DocIdContext, DocTypeContext} from './doc-ids'
import {DeprecatedNote} from './DeprecatedNote'
import {orUnset, withField} from '../lib/with-field'
import {objectLayout} from '../lib/item-fields'
import {textRows} from '../lib/text-rows'
export {DocIdContext, DocTypeContext}
/** J52: the field path the URL asks for (`path=`), so an array can open the item it sits in. */
export const UrlPathContext = createContext<string | undefined>(undefined)
/** A manually opened dialog's children start fresh instead of following its previous URL. */
export const OpenedByHandContext = createContext(false)
/** Puts a path in the pane's URL (replaced): an array item or text block opened or closed by hand. */
export const WriteUrlPathContext = createContext<((path: string | undefined) => void) | null>(null)
/** The form is shut (the published version, a revision, a seat that may not write): its fieldset is disabled. */
export const FormDisabledContext = createContext(false)
/** A field of such a form takes no file, and the browser does not open the dropped one in place of the studio. */
const NO_FILES = {
  onDragOver: (e: DragEvent<HTMLElement>) => carriesFiles(e) && (e.preventDefault(), (e.dataTransfer.dropEffect = 'none')),
  onDrop: (e: DragEvent<HTMLElement>) => carriesFiles(e) && e.preventDefault(),
}
/** D02, LiveView's Classic: a Freeform type's body regions are read here and edited in Freeform, which `open` switches to. */
export const FreeformBodyContext = createContext<{regions: Set<string>; open: () => void; readOnly?: FreeformReadOnlyReason | null} | null>(null)

const LEVEL_ICON: Record<Level, () => ReactElement> = {error: ErrorOutline, warning: WarningOutline, info: InfoOutline}
const LEVEL_WORD: Record<Level, string> = {error: 'Validation error', warning: 'Validation warning', info: 'Validation info'}

/** Sanity's mark for an error, warning or info: one icon per level, the message on hover. */
export function LevelIcon({level, label}: {level: Level; label?: string}) {
  const t = useT()
  const Icon = LEVEL_ICON[level]
  return (
    <span className="error-icon" data-level={level} role="img" aria-label={label || t(LEVEL_WORD[level])} title={label}>
      <Icon />
    </span>
  )
}

/** The mark beside a field label; `within`: also what a collapsed object hides. */
export function ProblemMark({path, within, id}: {path: string; within?: boolean; id?: string}) {
  const t = useT()
  const all = useProblems().filter((p) => markedAt(p, path, within))
  const level = worst(all)
  // Sanity's: under the pointer the mark lists every message, each with its level's icon, above it.
  const {anchor, tip} = useTip(() => (
    <span className="tip-problems">
      {all.map((p, i) => {
        const Icon = LEVEL_ICON[p.level]
        return (
          <span key={i} className="tip-problem">
            <span className="error-icon" data-level={p.level}>
              <Icon />
            </span>
            {p.message}
          </span>
        )
      })}
    </span>
  ))
  if (!level) return null
  const problem = all.find((p) => p.level === level)!
  const Icon = LEVEL_ICON[level]
  return (
    <>
      <span className="error-icon" id={id} data-level={level} role="img" aria-label={`${t(LEVEL_WORD[level])}: ${problem.message}`} data-tip-side="top" {...anchor}>
        <Icon />
      </span>
      {tip}
    </>
  )
}

/**
 * One field: label, error mark, input. Memoized (J44): a keystroke re-renders the
 * field it changed, not all 200 of a long doc. So the props must stay steady while
 * typing (DocumentPane keeps onChange and openRef stable), and only a field with a
 * condition reads the whole doc. Hidden and read-only follow the doc as it is edited (J30).
 */
export const FieldView = memo(function FieldView(props: FieldProps) {
  // The studio config's hidden / readOnly callbacks for this field (Sanity's, with currentUser).
  // The one rule (lib/conditions.ts fieldState): what the schema settles up front is drawn here; the rest reads the doc.
  const type = useContext(DocTypeContext)
  const configPathOf = useContext(FieldConfigPathContext)
  if (alwaysHidden(props.field)) return null
  return dependsOnDoc(type ?? '', props.field, configPathOf(props.path), studio.form?.conditions) ? <ConditionalField {...props} /> : <FieldBody {...props} />
})

function ConditionalField(props: FieldProps) {
  const parent = useContext(ParentContext)
  const type = useContext(DocTypeContext) ?? ''
  const user = useCurrentUser()
  const configPathOf = useContext(FieldConfigPathContext)
  // Hidden by a condition or a role: not drawn, its value kept as it is (never cleared, never written).
  // One number (hidden 1, read-only 2), so each callback runs once a change and the field re-renders only when it flips.
  const bits = useDocSelect((doc) => {
    const s = doc && fieldState(type, props.field, doc, user, studio.form?.conditions, {path: configPathOf(props.path), value: props.value, parent})
    return s ? (s.hidden ? 1 : 0) | (s.readOnly ? 2 : 0) : 0
  })
  const hidden = (bits & 1) !== 0
  const readOnly = (bits & 2) !== 0
  useSteadyFocus(hidden)
  if (hidden) return null
  return <FieldBody {...props} readOnly={props.readOnly || readOnly} />
}

/**
 * J30: a field that comes or goes above the control you just used (Featured brings
 * its note back above the switch) leaves that control where it was on screen, as
 * Sanity's does: its place is read while the field flips, and the pane scrolls by
 * however far it moved. Several fields flipping at once: the first scroll covers all.
 */
function useSteadyFocus(hidden: boolean) {
  const was = useRef(hidden)
  const before = useRef<{el: Element; top: number} | null>(null)
  if (was.current !== hidden) {
    was.current = hidden
    const el = typeof document === 'undefined' ? null : document.activeElement
    before.current = el && el !== document.body && el.closest('.pane-body') ? {el, top: el.getBoundingClientRect().top} : null
  }
  useLayoutEffect(() => {
    const b = before.current
    before.current = null
    if (!b || !b.el.isConnected) return
    const moved = b.el.getBoundingClientRect().top - b.top
    const scroller = b.el.closest('.pane-body')
    if (moved && scroller) scroller.scrollTop += moved
  }, [hidden])
}

/** An object (or an image): a fieldset, its title the legend. Collapsible ones fold, like Sanity's. */
function ObjectField(props: FieldProps & {label: string; titleId: string; changed: boolean; review?: () => void}) {
  const {label, titleId, changed, review, ...field} = props
  const {collapsible, collapsed} = objectLayout(field.field.options)
  const opened = useContext(OpenObjectsContext)
  const formDisabled = useContext(FormDisabledContext)
  const open = !collapsible || (opened ? opened.isOpen(field.path, !collapsed) : !collapsed)
  return (
    <fieldset className="field object-field" data-collapsible={collapsible || undefined} data-open={collapsible ? open : undefined} {...(formDisabled && NO_FILES)}>
      <FieldActions {...field} titleId={titleId} />
      <FieldComments path={field.path} title={label} titleId={titleId} />
      {changed && review && <ChangeBar onClick={review} />}
      <legend>
        {collapsible ? (
          <button type="button" className="object-toggle" aria-expanded={open} onClick={() => opened?.toggle(field.path, !open)}>
            <span className="toggle-arrow" data-open={open}>
              <ToggleArrowRight />
            </span>
            <span id={titleId}>{label}</span>
          </button>
        ) : (
          <span id={titleId}>{label}</span>
        )}
        <DeprecatedNote field={field.field} path={field.path} />
        <ProblemMark path={field.path} within={!open} />
        <FieldPresenceHere path={field.path} />
      </legend>
      {field.field.description && <p className="field-desc">{field.field.description}</p>}
      {/* J65: a config input for the object (post.seo) replaces its subfields; renderDefault draws them. */}
      {open && <CustomOrDefault {...field} />}
    </fieldset>
  )
}

function FieldBody(props: FieldProps) {
  if (alwaysReadOnly(props.field)) props = {...props, readOnly: true}
  const changes = useContext(ChangesContext)
  const formDisabled = useContext(FormDisabledContext)
  // A block's dialog writes no paths of its own (null here): its paths are not the document's.
  const inForm = useContext(EditPathContext) !== null
  const label = props.field.title ?? props.field.name
  // The field's visible title: it describes the field's action and comment buttons (one per field, same names).
  const titleId = useId()
  const invalid = useProblems().some((p) => p.path === props.path && p.level === 'error') || undefined
  const box = useRef<HTMLDivElement>(null)
  useFieldAria(box, props.path, titleId, fieldAria(props.path, props.field, !!invalid))
  // Sanity's BooleanInput: a switch with its title and description beside it, in a box, the
  // validation mark and presence on its right (lib/boolean-box.ts). A config input replaces the switch.
  if (props.field.type === 'boolean' && !invalidValue(props.field, props.value)) {
    const {description} = booleanBox(props.field, props.value)
    return (
      <div ref={box} className="field" data-invalid={invalid} data-readonly={props.readOnly || undefined}>
        <FieldActions {...props} titleId={titleId} />
        <FieldComments path={props.path} title={label} titleId={titleId} />
        {changes?.changed.has(props.path) && <ChangeBar onClick={changes.review} />}
        <label className="bool-box">
          <CustomOrDefault {...props} />
          <span id={titleId}>{label}</span>
          <DeprecatedNote field={props.field} path={props.path} />
          {description && <span className="bool-desc" id={descId(props.path)}>{description}</span>}
          {/* A click on the mark or an avatar does not flip the switch. */}
          <span className="bool-status" onClick={(e) => e.preventDefault()}>
            <ProblemMark path={props.path} id={problemId(props.path)} />
            <FieldPresenceHere path={props.path} />
          </span>
        </label>
        <FieldClashCard path={props.path} readOnly={!!props.readOnly} />
      </div>
    )
  }
  // An object (or an image, with its own fields below it): a fieldset with its title as the legend.
  if (props.field.type === 'composite' || props.field.type === 'image' || props.field.type === 'geopoint')
    return (
      <ObjectField {...props} label={label} titleId={titleId} changed={!!changes?.changed.has(props.path)} review={changes?.review} />
    )
  // J68: a text field at any depth (seo.metaTitle) shows its diff in place, while its top-level field is changed.
  const diff =
    changes?.inline && inForm && PLAIN_TEXT_TYPES.has(props.field.type) && changes.changed.has(props.path.split(/[.[]/)[0]!)
      ? inlineDiffAt(changes.published, props.path, props.value)
      : null
  return (
    <div ref={box} className="field" data-invalid={invalid} data-readonly={props.readOnly || undefined} {...(formDisabled && NO_FILES)}>
      <FieldActions {...props} titleId={titleId} />
      <FieldComments path={props.path} title={label} titleId={titleId} />
      {changes?.changed.has(props.path) && <ChangeBar onClick={changes.review} />}
      <label htmlFor={props.path} id={`${props.path}-label`} onClick={(e) => {
        // Split panes repeat field paths. Native label lookup finds the first copy.
        if ((e.target as Element).closest('button, a, [role="button"]')) return
        const control = e.currentTarget.parentElement?.querySelector<HTMLElement>(`#${CSS.escape(props.path)}`)
        if (control?.matches('input, textarea, select, button') && e.currentTarget.control !== control) {
          e.preventDefault()
          control.focus()
        }
      }}>
        <span id={titleId}>{label}</span>
        <DeprecatedNote field={props.field} path={props.path} />
        <ProblemMark path={props.path} id={problemId(props.path)} />
        <FieldPresenceHere path={props.path} />
      </label>
      <FieldZone field={props.field} path={props.path} value={props.value} />
      {props.field.description && <p className="field-desc" id={descId(props.path)}>{props.field.description}</p>}
      <FieldClashCard path={props.path} readOnly={!!props.readOnly} />
      {diff?.changed ? (
        <InlineDiff before={diff.before} after={props.value} multiline={props.field.type === 'text' || props.field.type === 'markdown'}>
          <CustomOrDefault {...props} />
        </InlineDiff>
      ) : (
        <CustomOrDefault {...props} />
      )}
    </div>
  )
}

/**
 * What a screen reader needs on a field's control (scout-6): aria-invalid while it has an
 * error, the problem and the description as its description, and its name the title alone
 * (the label also holds the mark, whose words read as part of the name). Set on whichever
 * control carries the field's id, for every input kind at once, again when it is redrawn
 * (a reference turning from its preview to its search). A control's own invalid (a date
 * typed wrong) is left as it is.
 */
function useFieldAria(box: RefObject<HTMLElement | null>, path: string, titleId: string, aria: ReturnType<typeof fieldAria>) {
  const by = aria['aria-describedby']
  const invalid = !!aria['aria-invalid']
  useLayoutEffect(() => {
    const root = box.current
    if (!root) return
    const apply = () => {
      const c = root.querySelector<HTMLElement>(`#${CSS.escape(path)}`)
      // [role=textbox]: a Portable Text editor, described by the field as Sanity's is (task-94186a5d3563bcf0).
      if (!c?.matches('input, textarea, select, [role=combobox], [role=group], [role=radiogroup], [role=textbox]')) return
      if (by) c.setAttribute('aria-describedby', by)
      else c.removeAttribute('aria-describedby')
      if (invalid) (c.setAttribute('aria-invalid', 'true'), (c.dataset.fieldInvalid = ''))
      else if ('fieldInvalid' in c.dataset) (c.removeAttribute('aria-invalid'), delete c.dataset.fieldInvalid)
      if (!c.hasAttribute('aria-label') && c.getAttribute('aria-labelledby') !== titleId) c.setAttribute('aria-labelledby', titleId)
    }
    apply()
    const redrawn = new MutationObserver(apply)
    redrawn.observe(root, {childList: true, subtree: true})
    return () => redrawn.disconnect()
  }, [box, path, titleId, by, invalid])
}

/** J68: the plain-text inputs Sanity's "Inline changes" marks in place. */
const PLAIN_TEXT_TYPES = new Set(['string', 'url', 'email', 'text', 'markdown'])

/**
 * J68: a changed text field as Sanity's "Inline changes" draws it: the text with what
 * was removed since publish struck through and what was added marked. Laid over the
 * input, which takes the click; while you type, the plain input shows.
 */
function InlineDiff({before, after, multiline, children}: {before: unknown; after: unknown; multiline: boolean; children: ReactElement}) {
  const [editing, setEditing] = useState(false)
  const str = (v: unknown) => (v == null ? '' : String(v))
  return (
    <div className="inline-diff" onFocus={() => setEditing(true)} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setEditing(false)}>
      {children}
      {!editing && (
        <div className="inline-diff-view" data-multiline={multiline || undefined} data-testid="inline-diff" aria-hidden="true">
          {textDiff(str(before), str(after)).map((seg, i) => (seg.kind === 'removed' ? <del key={i}>{seg.text}</del> : seg.kind === 'added' ? <ins key={i}>{seg.text}</ins> : <span key={i}>{seg.text}</span>))}
        </div>
      )}
    </div>
  )
}

/**
 * A reference's search filter: the studio config's for this field (`form.referenceFilters`,
 * Sanity's filter callback, asked of the document as it is edited), else the schema's
 * `options.filter`. Read as a string, so the field draws again only when the filter changes.
 * `parent`: what the callback gets as such (an array of references passes the array).
 */
export function useRefFilter(options: unknown, path: string, value: unknown, parent?: unknown): RefFilter | undefined {
  const type = useContext(DocTypeContext) ?? ''
  const holder = useContext(ParentContext)
  const configPathOf = useContext(FieldConfigPathContext)
  const filters = studio.form?.referenceFilters
  const asked = useDocSelect((doc) => (filters && doc ? JSON.stringify(configRefFilter(filters, type, configPathOf(path), {document: doc, parent: parent ?? holder, value}) ?? null) : 'null'))
  return useMemo(() => (JSON.parse(asked) as GroqRefFilter | null) ?? refFilterOf(options), [asked, options])
}

/** A reference field's search, its filter the config's (form.referenceFilters) on the document as it is, else the schema's. */
function ReferenceInput({field, ...props}: Omit<ComponentProps<typeof RefInput>, 'types' | 'filter'> & {field: Field}) {
  return <RefInput {...props} types={refTypesOf(field)} filter={useRefFilter(field.options, props.id, props.stored)} />
}

/** J65: the studio config's input for this field, array items included (it can render the default), else the default. */
function CustomOrDefault(props: FieldProps) {
  const type = useContext(DocTypeContext)
  const configPathOf = useContext(FieldConfigPathContext)
  const Custom = type ? inputFor(studio.form?.inputs, type, configPathOf(props.path)) : undefined
  if (!Custom) return <FieldInput {...props} />
  return <Custom field={props.field} path={configPathOf(props.path)} value={props.value} onChange={props.onChange} readOnly={props.readOnly} renderDefault={() => <FieldInput {...props} />} />
}

/** Sanity's change bar (J15): a thin line beside a field the draft changed; it opens Review changes. */
function ChangeBar({onClick}: {onClick: () => void}) {
  const t = useT()
  return <button type="button" className="change-bar" aria-label={t('change bar\u0004Review changes')} title={t('change bar\u0004Review changes')} onClick={onClick} />
}

/**
 * Sanity's field "…" menu (J29), shown on hover or focus at the top right of a
 * field: Copy field, Paste field. A paste whose schema type doesn't match is
 * refused with Sanity's toast. Absolutely placed, so it never moves the form.
 */
/**
 * J29: Cmd/Ctrl+C and V on a focused field that isn't text (an object, an image, a
 * switch, an array row) copy and paste it, as Sanity's form does. Each field (and
 * array row) registers its copy/paste on its element; the pane's keydown finds the
 * nearest one (see DocumentPane). `path`: an array field's, so its rows find it; a row's
 * paste passes `at`, where the copied items go in (lib/array-paste.ts).
 */
export const fieldClipboard = new WeakMap<Element, {copy: () => void; paste?: (at?: number) => void; path?: string}>()

function FieldActions({field, path, value, onChange, readOnly, titleId}: FieldProps & {titleId: string}) {
  const t = useT()
  const docStore = useContext(DocContext)
  const user = useCurrentUser()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const doc = {id: useContext(DocIdContext) ?? undefined, type: useContext(DocTypeContext) ?? undefined}
  const target = useMemo(() => ({}), [doc.id, doc.type, path, field.type])
  const active = () => wrap.current && latest.current.target === target && latest.current.allow.paste && !latest.current.disabled
  const doCopy = () => void copy({kind: 'field', field: {name: field.name, sig: signature(field), value}}, doc)
  // What the system clipboard holds now: anything but a copied field is nothing to paste (Sanity's info toast).
  const doPaste = async (at?: number) => {
    const clip = await read()
    if (!active()) return
    const item = clip?.kind === 'field' ? clip.field : undefined
    // Nothing copied, something else copied since, or an empty copy (kept by an older studio): nothing to paste.
    if (!item || isEmpty(item.value, item.sig)) return toast({title: tBrowser('Nothing to paste')})
    return latest.current.applyPaste(item, value, at)
  }
  // A save unsets cleared text except for the document title (edits.ts, toPatch).
  // A select can have an actual empty-string option, so only compare plain text this way.
  const sameForPaste = (a: unknown, b: unknown) =>
    equal(a, b) || (path !== 'title' && PLAIN_TEXT_TYPES.has(field.type) && (a == null || a === '') && (b == null || b === ''))
  // Use the current field for an insertion. A replacement must still match what the editor saw.
  const applyPaste = async (item: ClipField, original: unknown, at?: number): Promise<void> => {
    if (!appends(item, signature(field), at) && !sameForPaste(original, value))
      return toast({tone: 'caution', key: 'field-paste-changed', title: (t) => t('The field changed, so nothing was pasted.')})
    const pasted = transfer(item, field, value, at, (key, vars) => ({key, vars}))
    if ('why' in pasted) return toast({tone: 'critical', key: JSON.stringify(['invalid-field-paste', pasted.why]), title: (t) => t('Invalid clipboard item'), description: (t) => t(pasted.why.key, pasted.why.vars)})
    // Inside this object or its items, a field read-only, or hidden from this person but shown to another role, keeps its value (lib/paste-locked.ts).
    // A rich-text object is walked as its dialog shows it, with the dialog's schemas: waited for, never guessed.
    const doc = docStore.doc
    // "Another role": each the workspace defines; today's five when Barkpark does not say (lib/workspace-roles.ts).
    const out = await pasteFieldWith(qc, field, path, pasted.value, value, user, doc && doc._type ? {type: doc._type, doc, after: setPath(doc, path, pasted.value), rules: studio.form?.conditions} : null)
    if (!active()) return
    // A schema read can take time too. Check the new list again without reading the clipboard twice.
    if (!sameForPaste(value, latest.current.value)) return latest.current.applyPaste(item, original, at)
    if ('refused' in out) return toast({tone: 'critical', key: 'field-paste-schemas', title: (t) => t(SCHEMAS_NOT_LOADED)})
    // A paste that would leave an array past its max and longer than it was is refused (lib/array-max.ts);
    // one under it that a kept locked item takes past it says so.
    const refusal = maxRefusal(field, value, pasted.value, out.value)
    if (refusal) return toast({tone: 'caution', key: `field-paste-${refusal}`, title: (t) => t(refusal)})
    latest.current.onChange(out.value)
  }
  // An array's disableActions (Sanity's): 'copy' takes Copy field, 'add' Paste field, from the menu and the keys alike.
  const allow = actions(field.options)
  const disabled = useContext(FormDisabledContext) || readOnly
  const current = {doCopy, doPaste, applyPaste, target, value, onChange, disabled, allow}
  const latest = useRef(current)
  latest.current = current
  const wrap = useRef<HTMLDivElement | null>(null)
  const register = (el: HTMLDivElement | null) => {
    wrap.current = el
    const host = el?.parentElement
    // Registered even with both taken away: Cmd/Ctrl+C or V then stops here, not at the field around it.
    if (host) fieldClipboard.set(host, {path, copy: () => latest.current.allow.copy && latest.current.doCopy(), paste: (at) => latest.current.allow.paste && !latest.current.disabled && latest.current.doPaste(at)})
  }
  // Sanity's opens to the right of the button; with no room before the pane's edge (ours clips), above it.
  useLayoutEffect(() => {
    const menu = wrap.current?.querySelector<HTMLElement>('.field-menu')
    if (!menu) return
    const edge = Math.min(document.documentElement.clientWidth, menu.closest('.pane')?.getBoundingClientRect().right ?? Infinity)
    if (menu.getBoundingClientRect().right <= edge) return
    menu.dataset.side = 'top'
    // Above and centred, it stays 4 px inside the window as Sanity's (267.7..386 at 390).
    const r = menu.getBoundingClientRect()
    const shift = Math.max(Math.min(0, edge - 4 - r.right), 4 - r.left)
    if (shift) menu.style.translate = `calc(-50% + ${shift}px) 0`
  }, [open])
  return (
    <div ref={register} className="field-actions" data-open={open || undefined} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && close()}>
      {(allow.copy || allow.paste) && (
      <button type="button" className="icon-btn" aria-label={t('Field actions')} aria-describedby={titleId} data-tip={t('Field actions')} data-tip-side="top" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Ellipsis />
      </button>
      )}
      {open && (
        <MenuPopover className="popover menu field-menu" onClose={close} aria-label={t('Field actions')}>
          {allow.copy && (
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            autoFocus
            onClick={() => {
              doCopy()
              close()
            }}
          >
            <span className="menu-icon-text">
              <Copy /> {t('Copy field')}
            </span>
          </button>
          )}
          {allow.paste && (
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            disabled={readOnly}
            onClick={() => {
              close()
              doPaste()
            }}
          >
            <span className="menu-icon-text">
              <ClipboardIcon /> {t('Paste field')}
            </span>
          </button>
          )}
        </MenuPopover>
      )}
    </div>
  )
}

// Inputs carry id=<field path>, like Sanity's, so the e2e rig drives both studios
// the same way. Editable now: string, slug, text, number, datetime, boolean,
// object subfields, references (search + pick). Arrays and rich text: J09/J10.
function FieldInput({field, path, value, openRef, onChange, readOnly}: FieldProps) {
  const t = useT()
  const editPath = useContext(EditPathContext)
  const invalid = useProblems().some((p) => p.path === path && p.level === 'error')
  // A form shown to read (the published version, a revision, no write access): its fieldset
  // disables the inputs, and the text editor (no input, the fieldset does not reach it) is told.
  const formDisabled = useContext(FormDisabledContext)
  // A fix-it card's buttons write the value: a read-only field (its condition, a role) keeps them shut.
  const shut = (card: ReactElement) => (readOnly ? <fieldset className="readonly-wrap" disabled>{card}</fieldset> : card)
  // S4a: Portable Text in a rich text field (a Sanity import, gyl's bodies) edits in place.
  if (isPortableTextField(field, value)) {
    // Blocks without keys, or sharing one: fixed first, as Sanity asks.
    const keys = Array.isArray(value) && keyProblem(value)
    if (keys) return shut(<KeysAlert problem={keys} onChange={onChange} />)
    return <PortableTextField id={path} field={field} value={value as PtBlock[] | undefined} onChange={onChange} readOnly={readOnly || formDisabled} openRef={openRef} />
  }
  // J39: a stored value this input can't edit gets Sanity's fix-it card instead.
  const wrongType = invalidValue(field, value)
  if (wrongType) return shut(<InvalidValueCard invalid={wrongType} value={value} onChange={onChange} />)
  // An asset from elsewhere (a Sanity export, a Sanity asset id): kept as it is, never read as empty.
  const foreign = unsupportedAsset(field, value)
  if (foreign) return shut(<UnsupportedAssetCard asset={foreign} value={value} onChange={onChange} />)
  const str = value == null ? '' : String(value)
  // Text stays focusable and selectable when read-only (Sanity does the same); other controls disable.
  if (readOnly && !['string', 'url', 'email', 'text', 'slug', 'composite', 'datetime', 'arrayOf', 'markdown', 'date', 'time', 'tags', 'color', 'source', 'json', 'localizedText', 'codelist'].includes(field.type))
    return (
      <fieldset className="readonly-wrap" disabled>
        <FieldInput field={field} path={path} value={value} openRef={openRef} onChange={onChange} />
      </fieldset>
    )
  switch (field.type) {
    case 'string':
    case 'url':
    case 'email':
      return <TextInput id={path} value={str} onChange={onChange} readOnly={readOnly} kind={field.type === 'string' ? undefined : field.type} />
    case 'slug':
      // Sanity-shaped data (an import) holds {current}; Barkpark a string.
      return <SlugInput id={path} value={value && typeof value === 'object' ? String((value as {current?: unknown}).current ?? '') : str} stored={value} onChange={onChange} source={(field.options as {source?: string})?.source} maxLength={(field.options as {maxLength?: number})?.maxLength} table={(field.options as {slugify?: unknown})?.slugify} readOnly={readOnly} />
    case 'text':
      return <TextInput id={path} value={str} onChange={onChange} rows={textRows(field)} readOnly={readOnly} />
    case 'number':
    case 'float':
    case 'integer':
      // Sanity's number options.list (G4): the same choices as a string list, storing the number.
      if (hasList(field)) return <SelectInput id={path} field={field} value={value} onChange={onChange} />
      return <NumberInput id={path} value={value as number | undefined} onChange={onChange} integer={field.type === 'integer'} />
    // Barkpark-native types (B04), after the LiveView Studio.
    case 'markdown':
      return <TextInput id={path} value={str} onChange={onChange} rows={textRows(field)} readOnly={readOnly} />
    case 'date':
      return <DateTimeInput id={path} value={str || undefined} onChange={onChange} readOnly={readOnly} dateOnly options={field.options as DateOptions | undefined} />
    case 'time':
      return <input id={path} className="input" type="time" value={str} readOnly={readOnly} onChange={(e) => onChange(e.target.value || undefined)} />
    case 'tags':
      return <TagsInput id={path} value={value} onChange={onChange} readOnly={readOnly} />
    case 'color':
      return <ColorInput id={path} value={value} onChange={onChange} readOnly={readOnly} colorList={(field.options as {colorList?: unknown} | undefined)?.colorList} />
    case 'source':
      return <SourceView id={path} value={value} />
    case 'json':
      return <ReadOnlyJson id={path} value={value} />
    case 'localizedText':
      return <LocalizedTextInput id={path} languages={field.languages ?? []} fallbackChain={field.fallbackChain} value={value} onChange={onChange} readOnly={readOnly} />
    case 'codelist':
      return <CodelistInput id={path} codelistId={field.codelistId} value={value} onChange={onChange} readOnly={readOnly} />
    case 'datetime':
      return <DateTimeInput id={path} value={value as string | undefined} onChange={onChange} readOnly={readOnly} options={field.options as DateOptions | undefined} />
    case 'select':
      return <SelectInput id={path} field={field} value={value} onChange={onChange} />
    case 'boolean': {
      // Sanity's `options.layout: 'checkbox'`: a checkbox instead of the switch.
      // Not set yet: Sanity draws either indeterminate (a dash, the switch's thumb midway), not off.
      const bool = booleanBox(field, value)
      if (bool.layout === 'checkbox')
        return <input id={path} type="checkbox" className="checkbox" checked={bool.checked} ref={(el) => void (el && (el.indeterminate = bool.indeterminate))} onChange={(e) => onChange(e.target.checked)} />
      return (
        <span className="switch" data-indeterminate={bool.indeterminate || undefined}>
          <input id={path} type="checkbox" role="switch" checked={bool.checked} onChange={(e) => onChange(e.target.checked)} />
          <span />
        </span>
      )
    }
    case 'reference':
      return (
        <ReferenceInput
          id={path}
          field={field}
          disableNew={!!(field.options as {disableNew?: boolean} | undefined)?.disableNew}
          // A Sanity-shaped reference ({_ref}, as an import from Sanity holds it) reads as its id;
          // a pick keeps that shape and the field's strength (lib/refs.ts pickedRef).
          value={refId(value)}
          stored={value}
          weak={field.weak}
          invalid={invalid}
          onChange={onChange}
          linkFor={(id, type) => openRef(type, id, path)}
        />
      )
    case 'arrayOf': {
      const items = (value as unknown[]) ?? []
      const keys = keyProblem(items)
      if (keys) return shut(<KeysAlert problem={keys} onChange={onChange} />)
      // Barkpark serves `of` as a list when it names member types. Several objects (a page
      // builder) are rows of items, each by its own member (task-3da190705a269df1); a list of
      // one is that member.
      const members = membersOf(field)
      if (isObjectMembers(members)) return <ObjectArrayInput id={path} field={field} value={value} onChange={onChange} readOnly={readOnly || formDisabled} openRef={openRef} />
      if (Array.isArray(field.of) && members.length === 1) field = {...field, of: members[0]}
      // Several reference members: one reference to all their types, drawn by RefArrayInput (task-3324220d080ea394).
      if (isReferenceMembers(members)) field = {...field, of: mergedReference(members)}
      if (field.of?.type === 'reference') return <RefArrayInput id={path} field={field} value={value} onChange={onChange} readOnly={readOnly} openRef={openRef} />
      // Sanity's array of primitives (lib/array-members.ts primitiveEditor): a string or number list
      // with `options.list` is a set of checkboxes (a grid with layout 'grid'); strings with layout
      // 'tags' are chips; otherwise sortable rows, each the member type's own input.
      const editor = primitiveEditor(field.of, field.options)
      if (editor === 'checkboxes') return <CheckboxList id={path} choices={(field.options as {list: Choice[]}).list} grid={(field.options as {layout?: string}).layout === 'grid' || field.layout === 'grid'} value={items} onChange={onChange} readOnly={readOnly} />
      if (editor === 'tags') return <TagsInput id={path} value={value} onChange={onChange} readOnly={readOnly} />
      if (editor === 'text') return <StringArrayInput id={path} value={value} onChange={onChange} readOnly={readOnly} options={field.options} max={maxItems(field.validation)} />
      if (editor) return <PrimitiveArrayInput id={path} value={value} onChange={onChange} readOnly={readOnly} options={field.options} max={maxItems(field.validation)} input={editor} sig={signature(field)} />
      if (field.of?.type === 'composite' || field.of?.type === 'image') return <ObjectArrayInput id={path} field={field} value={value} onChange={onChange} readOnly={readOnly || formDisabled} openRef={openRef} />
      return (
        <div className="tags" id={path}>
          {items.map((v, i) => (
            <span key={i} className="tag">
              {String(v)}
            </span>
          ))}
        </div>
      )
    }
    case 'geopoint':
    case 'composite': {
      // Sanity's code object (@sanity/code-input): a code editor, not four subfields.
      if (isCodeField(field)) return <CodeField id={path} field={field} value={value} onChange={onChange} readOnly={readOnly} />
      // Sanity's table object (@sanity/table): a grid of cells, not a list of row objects.
      if (isTableField(field)) return <TableInput id={path} field={field} value={value} onChange={onChange} readOnly={readOnly} />
      // Sanity's geopoint is an object of three numbers (no map without its plugin).
      const fields = field.type === 'geopoint' ? GEOPOINT.map((f) => ({...f, title: t(f.title!)})) : (field.fields ?? [])
      const unknown = unknownObjectFields(fields, value)
      const sub = (f: Field) => (
        <FieldView
          key={f.name}
          field={readOnly ? {...f, readOnly: true} : f}
          path={`${path}.${f.name}`}
          value={(value as Record<string, unknown>)?.[f.name]}
          openRef={openRef}
          // Barkpark patches paths (task-bfb66a2ff491f6e7): a subfield edit sends
          // only its own path, so two editors on different subfields both keep theirs.
          // A geopoint too (task-90f4187e4b90c2a8): it sent the whole object, built on the
          // value a render old, so lat, lng and alt typed or cleared in quick succession
          // undid each other (a typed lat never stored, a cleared lng came back). Its
          // _type goes once, on its own path.
          onChange={(v) => {
            if (!editPath) return onChange(orUnset(withField({...(field.type === 'geopoint' ? {_type: 'geopoint'} : {}), ...(value as Record<string, unknown>)}, f.name, v)))
            if (field.type === 'geopoint' && (value as {_type?: unknown} | undefined)?._type !== 'geopoint') editPath(`${path}._type`, 'geopoint')
            editPath(`${path}.${f.name}`, v)
          }}
        />
      )
      return (
        <div className="fieldset" id={path} style={inColumns(objectLayout(field.options).columns)}>
          <ParentContext.Provider value={(value as Record<string, unknown> | undefined) ?? {}}>
            {inFieldsets(fields, field.fieldsets).map((g) => ('set' in g ? <Fieldset key={`fs:${g.set.name}`} path={`${path}.${g.set.name}`} fieldset={g.set} fields={g.fields} base={`${path}.`} values={value as Record<string, unknown> | undefined}>{g.fields.map(sub)}</Fieldset> : sub(g)))}
          </ParentContext.Provider>
          {/* B14: keys the object holds that its schema lacks, each with Remove field (Sanity's card, at every depth). */}
          {unknown.length > 0 && shut(<UnknownFields doc={value as Record<string, unknown>} names={unknown} onRemove={(name) => (editPath ? editPath(`${path}.${name}`, undefined) : onChange(orUnset(withField(value as Record<string, unknown>, name, undefined))))} />)}
        </div>
      )
    }
    case 'richText': {
      const broken = richTextProblem(value)
      if (broken) return shut(<RichTextCard problem={broken} onChange={onChange} />)
      // J10: a block-editor field is Barkpark's canvas (decision 0004), scoped to the field.
      return field.editor === 'blocks' && !path.includes('.') ? <BodyCanvas field={path} definition={field} title={field.title ?? field.name} value={value} readOnly={readOnly} openRef={openRef} /> : <ClassicBody id={path} value={value} />
    }
    case 'image':
      return <ImageInput id={path} field={field} value={value} onChange={onChange} readOnly={readOnly} openRef={openRef} />
    case 'file':
      return <FileInput id={path} field={field} value={value} onChange={onChange} readOnly={readOnly} openRef={openRef} />
    default:
      // A type this Studio has no editor for: never "[object Object]".
      return value !== null && typeof value === 'object' ? <ReadOnlyJson id={path} value={value} note={t('read-only — no editor for this field type yet')} /> : <input id={path} className="input" readOnly value={str} />
  }
}

/**
 * The input owns its text between renders: React Query delivers cache updates a
 * tick later, and a controlled input re-rendered with that older value drops the
 * keystrokes typed in between. A new value from outside (remote edit) still wins.
 */
export function TextInput({id, value, onChange, rows, readOnly, label, kind, invalid}: {id: string; value: string; onChange: (v: unknown) => void; rows?: number; readOnly?: boolean; label?: string; kind?: 'url' | 'email'; /** An error on this input alone (a list's row); a field's own is set by its field (useFieldAria). */ invalid?: boolean}) {
  const [local, setLocal] = useState(value)
  const [seen, setSeen] = useState(value)
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const caret = useRef<number | null>(null)
  if (value !== seen) {
    // Someone else's edit (J06): keep the caret on the same text, not at the end (F6).
    const el = ref.current
    if (el && el === document.activeElement && el.value !== value) caret.current = mapCaret(el.value, value, el.selectionStart ?? 0)
    setSeen(value)
    setLocal(value)
  }
  useLayoutEffect(() => {
    if (caret.current === null) return
    ref.current?.setSelectionRange(caret.current, caret.current)
    caret.current = null
  })
  const change = (v: string) => {
    setLocal(v)
    onChange(v)
  }
  return rows ? (
    <textarea ref={ref} id={id} className="input" rows={rows} value={local} readOnly={readOnly} aria-label={label} onChange={(e) => change(e.target.value)} onKeyDown={keepPaneStill} />
  ) : (
    // A phone's keyboard for the kind, as Sanity's UrlInput / EmailInput: "/" and ".com" for a url,
    // "@" for an email. An email stays type text: type=email has no caret API (the J06 caret above).
    <input ref={ref} id={id} className="input" type={kind === 'url' ? 'url' : undefined} inputMode={kind} value={local} readOnly={readOnly} aria-label={label} aria-invalid={invalid || undefined} onChange={(e) => change(e.target.value)} onKeyDown={keepPaneStill} />
  )
}

/**
 * Home/End with the caret already at that end (of its line, in a text area) do nothing
 * in the field, so the browser scrolls the pane instead (a jump Sanity doesn't make; J20's
 * excerpt, End then typing, showed Main image and Body for a moment). Swallow those.
 */
function keepPaneStill(e: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
  const el = e.currentTarget
  const at = el.selectionStart
  if (at === null || at !== el.selectionEnd) return
  // Ctrl/Cmd+Home/End go to the whole text's end, plain Home/End to the line's.
  const whole = e.ctrlKey || e.metaKey
  const atEnd = at === el.value.length || (!whole && el.value[at] === '\n')
  const atStart = at === 0 || (!whole && el.value[at - 1] === '\n')
  if ((e.key === 'End' && atEnd) || (e.key === 'Home' && atStart)) e.preventDefault()
}

/** A slug: a text input plus Sanity's Generate, from options.source, a dotted path from the document root (`seo.title`). */
// `maxLength`: Sanity's slug option, cutting a generated slug (its default is 200).
// `table`: options.slugify, a built-in table's name ("nb", lib/slug.ts); Sanity's is a function.
function SlugInput({id, value, stored, onChange, source, maxLength = 200, table, readOnly}: {id: string; value: string; stored: unknown; onChange: (v: unknown) => void; source?: string; maxLength?: number; table?: unknown; readOnly?: boolean}) {
  const t = useT()
  const from = useDocSelect((doc) => slugSource(doc, source))
  const [, force] = useState(0)
  const doc = {id: useContext(DocIdContext), type: useContext(DocTypeContext)}
  const disabled = useContext(FormDisabledContext) || readOnly
  // Typing and Generate keep the stored shape ({_type: 'slug', current} stays one).
  const state = useRef({version: 0, text: value, stored, onChange})
  useLayoutEffect(() => () => { state.current.version++ }, [doc.id, doc.type, id, disabled])
  useLayoutEffect(() => { Object.assign(state.current, {stored, onChange}) })
  // An undo or remote edit cancels Generate. The form echoing our own typing does not.
  useLayoutEffect(() => {
    if (value !== state.current.text) state.current.version++
    state.current.text = value
  }, [value])
  const write = (next: unknown) => {
    const current = state.current
    current.version++
    current.text = String(next ?? '')
    current.onChange(slugWrite(current.stored, current.text))
  }
  const generate = async () => {
    if (disabled || typeof from !== 'string' || !from) return
    const request = ++state.current.version
    const slug = await slugify(from, maxLength, table)
    if (state.current.version === request) { write(slug); force((n) => n + 1) }
  }
  return (
    <div className="slug-row">
      <TextInput id={id} value={value} onChange={write} readOnly={readOnly} />
      {source && (
        <button
          type="button"
          className="btn-create btn-generate"
          // Sanity's stays enabled with an empty source; the click then does nothing.
          disabled={readOnly}
          onClick={generate}
        >
          {t('Generate')}
        </button>
      )}
    </div>
  )
}

const GEOPOINT: Field[] = [
  {name: 'lat', title: 'Latitude', type: 'number'},
  {name: 'lng', title: 'Longitude', type: 'number'},
  {name: 'alt', title: 'Altitude', type: 'number'},
]

/** A fieldset's or an object's fields in `columns` columns (Sanity's columns option); none below 2. */
const inColumns = (columns?: number): CSSProperties | undefined => (columns && columns > 1 ? {display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, columnGap: 20} : undefined)

type FieldsetDef = NonNullable<Field['fieldsets']>[number]
/** Sanity's fieldsets: fields that name one show together, in the order the first of them comes. */
export function inFieldsets(fields: Field[], fieldsets: Field['fieldsets'] = []): (Field | {set: FieldsetDef; fields: Field[]})[] {
  const out: (Field | {set: FieldsetDef; fields: Field[]})[] = []
  const groups = new Map<string, {set: FieldsetDef; fields: Field[]}>()
  for (const f of fields) {
    const def = f.fieldset ? fieldsets.find((s) => s.name === f.fieldset) : undefined
    if (!def) out.push(f)
    else if (groups.has(def.name)) groups.get(def.name)!.fields.push(f)
    else (groups.set(def.name, {set: def, fields: [f]}), out.push(groups.get(def.name)!))
  }
  return out
}

/**
 * One fieldset: its title (a fold when collapsible) and its fields, in `columns` columns.
 * Gone while each of its fields is hidden (Sanity's): `base` + a field's name is its path, `values` the object it sits in.
 */
export function Fieldset({path, fieldset, fields, base = '', values, children}: {path: string; fieldset: FieldsetDef; fields: Field[]; base?: string; values?: Record<string, unknown>; children: ReactNode}) {
  const opened = useContext(OpenObjectsContext)
  const parent = useContext(ParentContext)
  const type = useContext(DocTypeContext) ?? ''
  const user = useCurrentUser()
  const configPathOf = useContext(FieldConfigPathContext)
  // The rule each FieldView asks (fieldState), so the box goes exactly when its last field does.
  const shows = useDocSelect((doc) => !doc || fieldsetShows(fields, doc, (f) => fieldState(type, f, doc, user, studio.form?.conditions, {path: configPathOf(`${base}${f.name}`), value: values?.[f.name], parent}).hidden, fieldset))
  const {collapsible = false, collapsed = false, columns} = fieldset.options ?? {}
  const open = !(collapsible || collapsed) || (opened ? opened.isOpen(path, !collapsed) : !collapsed)
  const title = fieldset.title ?? fieldset.name
  if (!shows) return null
  return (
    <fieldset className="field object-field fieldset-group" data-collapsible={collapsible || collapsed || undefined} data-open={collapsible || collapsed ? open : undefined}>
      <legend>
        {collapsible || collapsed ? (
          <button type="button" className="object-toggle" aria-expanded={open} onClick={() => opened?.toggle(path, !open)}>
            <span className="toggle-arrow" data-open={open}>
              <ToggleArrowRight />
            </span>
            {title}
          </button>
        ) : (
          title
        )}
      </legend>
      {open && (
        <div className="fieldset" style={inColumns(columns)}>
          {children}
        </div>
      )}
    </fieldset>
  )
}

/** An array of strings or numbers picked from a list: one checkbox each (Sanity's), in a row of three with layout 'grid'. */
function CheckboxList({id, choices, grid, value, onChange, readOnly}: {id: string; choices: Choice[]; grid: boolean; value: unknown[]; onChange: (v: unknown) => void; readOnly?: boolean}) {
  const opts = choiceOptions(choices)
  const set = new Set(value.map(String))
  // Values go out as the list holds them: a number list stores numbers (lib/array-members.ts).
  const toggle = (v: string | number, on: boolean) => {
    const next = toggleChoice(choices, value, v, on)
    onChange(next.length ? next : undefined)
  }
  return (
    <div className="checkbox-list" id={id} role="group" data-grid={grid || undefined}>
      {opts.map((o) => (
        <label key={String(o.value)} className="checkbox-item">
          <input type="checkbox" className="checkbox" checked={set.has(String(o.value))} disabled={readOnly} onChange={(e) => toggle(o.value, e.target.checked)} />
          <span>{o.title}</span>
        </label>
      ))}
    </div>
  )
}

/**
 * Sanity's string or number list (J31, G4): `layout: "radio"` is a stacked list of radios in a box
 * with a reset button on the chosen row; otherwise a dropdown whose blank first option means "no value".
 * Values go out as the list holds them (6, never "6"); a bad schema entry (lib/list-options) is
 * drawn disabled. A stored value outside the list checks nothing and stays (validation says so).
 */
function SelectInput({id, field, value, onChange}: {id: string; field: Field; value: unknown; onChange: (v: unknown) => void}) {
  const t = useT()
  const options = listOptions(field)
  const badEntry = t("Not a value of this field's type: fix the schema")
  // Radios for `layout: "radio"` (Barkpark's) or `options.layout: "radio"` (Sanity's).
  const {radio, horizontal} = listLayout(field)
  if (radio) {
    // Sanity stacks the options unless `options.direction` is "horizontal"; its reset button sits on the chosen row.
    // A value outside the list checks no row, so its Clear sits under the list, where a horizontal one is.
    const known = options.some((o) => !o.bad && o.value === value)
    const clear = value !== undefined && (
      <button type="button" className="icon-btn" aria-label={t('Clear')} title={t('Clear')} onClick={() => onChange(undefined)}>
        <ResetCircle />
      </button>
    )
    return (
      <div className="radio-box" data-direction={horizontal ? 'horizontal' : 'vertical'}>
        <div role="group" aria-labelledby={`${id}-label`} id={id}>
          {options.map((o) => (
            <div key={String(o.value)} className="radio-row">
              <label className="radio">
                <input type="radio" name={id} checked={!o.bad && value === o.value} disabled={o.bad} title={o.bad ? badEntry : undefined} onChange={() => onChange(o.value)} />
                {o.icon && <OptionIconMark icon={o.icon} />}
                <span>{o.title}</span>
              </label>
              {!horizontal && value === o.value && clear}
            </div>
          ))}
        </div>
        {(horizontal || !known) && clear}
      </div>
    )
  }
  const index = options.findIndex((o) => !o.bad && o.value === value)
  // A native option draws text only: the chosen entry's icon sits in the box, left of its title.
  const icon = options[index]?.icon
  return (
    <span className="select-box" data-icon={icon ? '' : undefined}>
      {icon && <OptionIconMark icon={icon} />}
      <select id={id} className="input" value={index} onChange={(e) => onChange(Number(e.target.value) < 0 ? undefined : options[Number(e.target.value)]!.value)}>
        <option value={-1} />
        {options.map((o, i) => (
          <option key={i} value={i} disabled={o.bad} title={o.bad ? badEntry : undefined}>
            {o.title}
          </option>
        ))}
      </select>
      <ChevronDown />
    </span>
  )
}

/** A list entry's icon (its `icon`, a desk icon name); a name the studio cannot draw shows nothing. */
function OptionIconMark({icon}: {icon: OptionIcon}) {
  return (
    <span className="option-icon">
      <DeskIcon name={icon.name} svg={icon.svg} />
    </span>
  )
}

/** Keeps what the user typed ("1.", "-") while the stored value stays a number. */
export function NumberInput({id, value, onChange, integer, label, readOnly, invalid}: {id: string; value: number | undefined; onChange: (v: unknown) => void; integer?: boolean; label?: string; readOnly?: boolean; /** An error on this input alone (a list's row). */ invalid?: boolean}) {
  const [text, setText] = useState<string | null>(null)
  // The studio's language decides the decimal separator (lib/number.ts): "1,5" is 1.5 in nb;
  // in English "1,500" is not a number, so the field is unset and keeps what was typed.
  const decimal = decimalSeparator(intlTag(useLocale()))
  const parse = (s: string) => parseNumber(s, decimal)
  // What was typed is shown as typed while it is being typed (never reformatted under the caret),
  // and a value coming back is ours unless it is one this input never sent: someone else's edit,
  // which wins. Shown only while it matched the stored value, fast typing lost most of its keys
  // ("123456789012345" stored as 12356825): an older save's echo landed between two keys and
  // put its number back under the caret.
  const mine = useRef(new Set<number | undefined>())
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    if (text !== null && !mine.current.has(value)) setText(null)
  }
  const send = (n: number | undefined) => (mine.current.add(n), onChange(n))
  // Otherwise the stored number in the language's own way: "59,9139" in nb, as Sanity's.
  const shown = text ?? (value == null ? '' : formatNumber(value, decimal))
  // Text left that isn't a number (English "1,500") stores nothing, so the field says so: a shown
  // value is never silently unset (task-cad5d4a8ee5f7893). Half-typed ("-", "1,") waits.
  const t = useT()
  const notNumber = text !== null && text !== '' && !typingNumber(text, decimal) && !Number.isFinite(parse(text))
  return (
    <>
    <input
      id={id}
      className="input"
      // The phone's number pad: digits only for integers.
      inputMode={integer ? 'numeric' : 'decimal'}
      value={shown}
      aria-label={label}
      readOnly={readOnly}
      aria-invalid={notNumber || invalid || undefined}
      onChange={(e) => {
        // Sanity's <input type="number"> takes no letters: a key that can't be part of a number
        // does nothing. Here it was kept on screen and the stored number went (unset), unsaid.
        if (/[^\d\s.,+\-eE]/.test(e.target.value)) return
        // Nor a space: "1 200" (nb's thousands) types as 1200.
        const typed = e.target.value.replace(/\s+/g, '')
        setText(typed)
        const n = parse(typed)
        // Not a number (yet): a sign or a separator so far, or "1,500" in English. The field is
        // unset, as Sanity's number input leaves it, and the text stays.
        // An integer field stores what was typed too (3.5 is 3.5) and validation says "Must be an
        // integer", as Sanity's: dropping the decimals put 3 there silently (task-aa91cf7ad7b51863).
        if (typed === '' || typingNumber(typed, decimal) || !Number.isFinite(n)) send(undefined)
        else send(n)
      }}
      // Sanity's is an <input type="number">: Up and Down step it by 1 (from 0 when empty),
      // keeping its decimals ("1.5" Up is 2.5, not 2.5000000000000004).
      onKeyDown={(e) => {
        if (readOnly || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
        e.preventDefault()
        const now = text !== null && Number.isFinite(parse(text)) ? parse(text) : (value ?? 0)
        const places = (String(now).split('.')[1] ?? '').length
        setText(null)
        send(Number((now + (e.key === 'ArrowUp' ? 1 : -1)).toFixed(places)))
      }}
      // Left, a number typed in the other way ("59.9" in nb) shows in the language's way.
      onBlur={() => text !== null && Number.isFinite(parse(text)) && (setText(null), mine.current.clear())}
    />
    {notNumber && <p className="field-error" role="alert">{t('Not a number')}</p>}
    </>
  )
}

// An inline object (J11, post-11's chip) carries its words in `text`.
type Inline = {type: string; value?: string; text?: string; children?: Inline[]}
type Block = {id: string; type: string; level?: number; tone?: string; content?: Inline[]}
const text = (nodes: Inline[] = []): string => nodes.map((n) => n.value ?? n.text ?? text(n.children)).join('')

/** A body the Classic form shows but can't save (a Freeform type's region): LiveView's note under it, and the way to Freeform when Freeform is editable. */
function ClassicBody({id, value}: {id: string; value: unknown}) {
  const t = useT()
  const freeform = useContext(FreeformBodyContext)
  if (!freeform?.regions.has(id)) return <RichText id={id} value={value} />
  if (freeform.readOnly) {
    return (
      <>
        <RichText id={id} value={value} />
        <p className="classic-body-note">
          {t('This body is written in blocks, which the Classic form cannot save. It cannot be edited while Freeform is read-only.')}
        </p>
      </>
    )
  }
  return (
    <>
      <RichText id={id} value={value} />
      <p className="classic-body-note">{t('This body is written in blocks, which the Classic form cannot save. Edit it in Freeform.')}</p>
      <button type="button" className="btn-create classic-body-open" onClick={freeform.open}>
        {t('Edit the body in Freeform')}
      </button>
    </>
  )
}

export function RichText({id, value}: {id: string; value: unknown}) {
  const blocks = ((value as {blocks?: Block[]})?.blocks ?? []) as Block[]
  return (
    <div className="input rich" id={id}>
      {blocks.map((b) =>
        b.type === 'heading' ? (
          <h2 key={b.id}>{text(b.content)}</h2>
        ) : b.type === 'callout' ? (
          <div key={b.id} className="callout">
            {text(b.content)}
          </div>
        ) : (
          <p key={b.id}>{text(b.content)}</p>
        ),
      )}
    </div>
  )
}


/**
 * J10: the body is drawn read-only until it is activated — a click, or Enter/typing
 * on it — then Barkpark's canvas mounts in its place with the caret at the end, as
 * Sanity's portable-text input asks for one click to activate. Until then a doc
 * with a body costs nothing extra (no canvas bundle, no block reads), and a remote
 * edit to the body just redraws.
 */
function BodyCanvas({field, definition, title, value, readOnly: ownReadOnly, openRef}: {field: string; definition: Field; title: string; value: unknown; readOnly?: boolean; openRef: OpenRef}) {
  const t = useT()
  const id = useContext(DocIdContext)
  const type = useContext(DocTypeContext)
  // D06, as Sanity's: an internal link opens its document in the next pane, from the
  // canvas's link card (Open) and, in a read-only body, from the link itself.
  const qc = useQueryClient()
  const navigate = usePaneNavigate()
  const openDoc = useCallback((docId: string, docType: string) => void navigate({href: openRef(docType, docId, '').href}), [navigate, openRef])
  // A body that can't be edited (read-only, or a shut form: Published, a revision) stays as it
  // is: no wake to edit, no toolbar, the canvas not editable; it follows its internal links itself.
  const vocabulary = definition.blocks
  const user = useCurrentUser()
  const objectsReadOnly = useDocSelect((doc) => !!doc && canvasObjectsReadOnly(type ?? '', definition, doc, user, studio.form?.conditions))
  const readOnly = useContext(FormDisabledContext) || !!ownReadOnly || objectsReadOnly
  const linksOpen = readOnly
  const follow = (docId: string) =>
    void qc.fetchQuery(anyDocQuery(docId)).then((doc) => (doc ? openDoc(docId, doc._type) : toast({tone: 'critical', title: t('This link points to a document that does not exist'), description: docId})))
  const [active, setActive] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const area = useExpandArea(box, expanded)
  // The block menu's placement follows expanding too, and leaves with the canvas.
  useEffect(() => {
    if (box.current) syncObjectMenu(box.current)
  }, [expanded])
  useEffect(() => () => document.documentElement.removeAttribute('data-bp-object-menu'), [])
  // Inline comments show on the read-only view too, and a click on one opens its thread.
  const staticBody = useRef<HTMLDivElement>(null)
  const pickComment = useStaticCommentHighlights(staticBody, field, !active, value)
  // Where the activating click landed, as (block id, text offset): the caret goes
  // there once the canvas is up (one click activates and places it). By keyboard:
  // the end of the text. Mapped by block, not by pixel: the canvas lays out a
  // little differently from the read-only view.
  const at = useRef<{block: string; offset: number} | null>(null)
  // F8: what is typed between the activating click (or key) and the canvas taking the
  // caret (its bundle and the blocks are still loading) is kept here and typed in once
  // it can take it — never dropped (it was, on a fresh page load: task-1dd00fd2a0dc1c60).
  // Text, Enter as a paragraph break, and the caret moves an author makes before typing
  // (line start and end, the arrows, Backspace: task-6a29d198c08c9123), in the order typed.
  const typed = useRef<string[]>([])
  const wakeDone = useRef(false)
  const wakeRetry = useRef<(() => void) | null>(null)
  const deferForWake = (retry: () => void) => {
    if (!typed.current.length) return false
    wakeRetry.current = retry
    return true
  }
  // The read-only body scrolls inside its box: the canvas opens scrolled (and sized,
  // when its corner was dragged) the same.
  const scrolled = useRef({top: 0, height: ''})
  // J59: a link to one of its blocks (`body[_key=="p1"]`, a click in Presentation's preview)
  // wakes the canvas with the caret at that block's start, as Sanity opens that paragraph.
  const urlPath = useContext(UrlPathContext)
  // D21: words a save never got to Barkpark are kept on this computer, and the canvas offers
  // them back when it opens. The body opens itself for that (not focused), or the offer would
  // wait for a click into it (closed offline, reopened: the long-offline run).
  const quiet = useRef(false)
  useEffect(() => {
    if (!readOnly && id && type && keptFor(type, id, field)) (quiet.current = true), setActive(true)
  }, [id, type, field, readOnly])
  useEffect(() => {
    const key = urlPath?.match(new RegExp(`^${field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\[_key=="([^"]+)"\\]$`))?.[1]
    if (!key || readOnly) return
    at.current = {block: key, offset: 0}
    setActive(true)
    box.current?.scrollIntoView({block: 'center'})
  }, [urlPath, field, readOnly])
  // A revision can lock the form while the canvas or its selection is
  // loading. Suspend replay until the draft is editable again.
  useLayoutEffect(() => {
    if (!active || readOnly || wakeDone.current) return
    const wokeFrom = document.activeElement
    // Until the caret is where the click put it, every key is kept here: before, one could
    // reach the canvas the moment it took focus, at its own first caret (task-6a29d198c08c9123).
    const keep = (e: KeyboardEvent) => {
      if (wakeDone.current || e.altKey || e.isComposing) return
      // Keys for another field the author went to meanwhile are that field's, not the body's.
      const at = document.activeElement
      if (at && at !== document.body && !box.current?.contains(at)) return
      const move = caretMove(e)
      if ((e.metaKey || e.ctrlKey) && !move) return
      const last = typed.current.length - 1
      const text = (s: string | undefined) => s !== undefined && !s.startsWith(MOVE) && s !== '\n'
      if (move) typed.current.push(move)
      else if (e.key.length === 1) text(typed.current[last]) ? (typed.current[last] += e.key) : typed.current.push(e.key)
      else if (e.key === 'Enter') typed.current.push('\n')
      else if (e.key === 'Backspace') typed.current[last] === '\n' || (text(typed.current[last]) && typed.current[last]!.length === 1) ? typed.current.pop() : text(typed.current[last]) ? (typed.current[last] = typed.current[last]!.slice(0, -1)) : typed.current.push(BACKSPACE)
      else return
      e.preventDefault()
    }
    addEventListener('keydown', keep, true)
    let gone = false
    const timer = setInterval(() => {
      const pm = box.current?.querySelector<HTMLElement>('.ProseMirror')
      if (!pm) return
      clearInterval(timer)
      const done = () => {
        removeEventListener('keydown', keep, true)
        if (gone) return
        wakeDone.current = true
        const retry = wakeRetry.current
        wakeRetry.current = null
        retry?.()
      }
      if (quiet.current && !typed.current.length) return void (done(), (quiet.current = false))
      quiet.current = false
      // The author went to another field while it woke (J10): the caret stays there. What
      // was typed for the body before that still goes in, and the focus goes back. A wake
      // from elsewhere (J59: Presentation's click on a paragraph) still takes the caret.
      const now = document.activeElement as HTMLElement | null
      const elsewhere = !!now && now !== wokeFrom && now !== document.body && !box.current?.contains(now)
      if (elsewhere && !typed.current.length) return done()
      const sel = getSelection()
      if (!pm.contains(document.activeElement)) {
        const scroller = box.current?.querySelector<HTMLElement>('.pd-canvas')
        if (scroller) (scroller.style.height = scrolled.current.height), (scroller.scrollTop = scrolled.current.top)
        pm.focus({preventScroll: !!scrolled.current.top})
      }
      // A caret the script moves reaches the canvas with the selectionchange after it; a key
      // replayed before that acts on the canvas's own caret (at the start, when it took the
      // focus itself as it came up: task-6a29d198c08c9123). Back in another field, at once.
      const read = () =>
        elsewhere ? Promise.resolve() : new Promise<void>((r) => (document.addEventListener('selectionchange', () => r(), {once: true}), setTimeout(r, 150)))
      void (async () => {
        // The click's spot, even when the canvas took the focus itself. By keyboard, or
        // below the text: the end, typed at once as before; read first, the canvas puts an
        // Enter there inside the last block's trailing break ("Two\n", J10).
        const target = at.current && caretIn(pm.querySelector<HTMLElement>(`[data-bp-id="${CSS.escape(at.current.block)}"]`), at.current.offset)
        // A card consumes typed text. Keys can arrive both before mount and
        // while the card selection settles, so choose the typing position
        // only after that wait. A plain click still leaves the card selected.
        const canvas = box.current?.querySelector('bp-paper-canvas') as (HTMLElement & {
          selectBlock?: (id: string) => boolean
          run?: (command: 'insertBlock', args: {type: 'paragraph'}) => boolean
          blocks: {id: string}[]
        }) | null
        const block = at.current?.block ?? (typed.current.length ? canvas?.blocks.at(-1)?.id : undefined)
        const card = !target && block && canvas?.selectBlock?.(block)
        if (card) {
          await read()
          const first = typed.current[0]
          if (!gone && first && !first.startsWith(MOVE)) {
            const opened = canvas?.run?.('insertBlock', {type: 'paragraph'})
            if (opened && first === '\n') typed.current.shift()
          }
        } else if (sel && target) sel.collapse(target.node, target.offset), await read()
        else if (sel) sel.selectAllChildren(pm), sel.collapseToEnd()
        // The canvas reads it as typed input (beforeinput), so it saves and undoes as typing
        // does. Keys typed meanwhile join the queue, in order.
        // Keep the last move queued until the canvas has read the selection.
        while (!gone && typed.current.length) {
          const run = typed.current[0]!
          const move = MOVES[run]
          if (move) {
            sel?.modify('move', ...move)
            await read()
            if (gone) return
          } else if (run === BACKSPACE) document.execCommand('delete')
          else document.execCommand(run === '\n' ? 'insertParagraph' : 'insertText', false, run === '\n' ? undefined : run)
          typed.current.shift()
        }
        done()
        if (elsewhere && !gone) now.focus()
      })()
    }, 30)
    return () => {
      gone = true
      wakeRetry.current = null
      clearInterval(timer)
      removeEventListener('keydown', keep, true)
    }
  }, [active, readOnly])
  if (!id || !type) return null
  const blocks = (value as {blocks?: PortableBlock[]} | undefined)?.blocks
  if (!active)
    return (
      <div
        className="body-canvas body-static"
        id={field}
        role="textbox"
        aria-multiline="true"
        aria-labelledby={`${field}-label`}
        aria-readonly={readOnly || undefined}
        tabIndex={0}
        onClick={(e) => {
          const anchor = (e.target as HTMLElement).closest('a')
          if (anchor) {
            if (anchor.getAttribute('href') === '#') e.preventDefault()
            else if (!anchor.target) {
              anchor.target = '_blank'
              anchor.rel = 'noopener noreferrer'
            }
            return
          }
          const link = linksOpen ? (e.target as HTMLElement).closest<HTMLElement>('[data-wikilink][data-doc-id]') : null
          if (link) return follow(link.dataset.docId!)
          const spot = clickedAt(e.clientX, e.clientY)
          scrolled.current.height = staticBody.current?.style.height ?? ''
          pickComment(spot)
          if (!readOnly) (at.current = spot), setActive(true)
        }}
        // Keys on the box itself; Enter or Space on the expand button is that button's own click.
        onKeyDown={(e) => {
          const link = linksOpen && e.key === 'Enter' ? (e.target as HTMLElement).closest<HTMLElement>('[data-wikilink][data-doc-id]') : null
          if (link) return e.preventDefault(), follow(link.dataset.docId!)
          if (readOnly || e.target !== e.currentTarget) return
          // J35: Cmd/Ctrl+Enter opens it expanded, as Sanity's hotkey.
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) return e.preventDefault(), setActive(true), setExpanded(true)
          if ((e.key === 'Enter' || e.key.length === 1) && !e.metaKey && !e.ctrlKey) {
            e.preventDefault()
            if (e.key.length === 1) typed.current = [e.key] // the key that wakes it is typed too
            setActive(true)
          }
        }}
      >
        <div className="body-bar">
          {!readOnly && <BodyToolbar host={box} vocabulary={vocabulary} onWake={() => setActive(true)} />}
          {!readOnly && <ExpandButton expanded={false} onClick={(e) => (e.stopPropagation(), setActive(true), setExpanded(true))} />}
        </div>
        <div className="bp-paper-editor-body" ref={staticBody} onScroll={(e) => (scrolled.current.top = e.currentTarget.scrollTop)}>{Array.isArray(blocks) && blocks.length ? <PortableDocPreview blocks={blocks} linksOpen={linksOpen} vocabulary={vocabulary} /> : <p className="muted">{t('Empty')}</p>}</div>
        {id && <BlockPresence docId={id} field={field} />}
      </div>
    )
  // J35: expand over the document pane and back. The same canvas stays mounted (only
  // its frame moves), the button never takes focus, and the caret is scrolled back
  // into view after: caret, selection and edits are kept.
  const toggle = () => {
    setExpanded((x) => !x)
    requestAnimationFrame(() => getSelection()?.focusNode?.parentElement?.scrollIntoView({block: 'nearest'}))
  }
  return (
    <div
      className="body-canvas"
      id={field}
      ref={box}
      data-expanded={expanded || undefined}
      style={expanded ? area : undefined}
      onMouseMove={(e) => markObjectHover(e.currentTarget, e.target as Element)}
      // Escape collapses. Caught before the canvas, whose own keymap takes Escape to
      // select the parent block; an open canvas menu or the link input keeps it.
      onKeyDownCapture={(e) =>
        // J35: Cmd/Ctrl+Enter toggles (before the canvas, whose keymap takes it for a line break),
        // but in a box around the text it is that box's: Replace all, send the comment, pick the link.
        isExpandKey(e) && !inOwnBox(e.currentTarget, e.target as Element)
          ? (e.preventDefault(), e.stopPropagation(), toggle())
          : expanded &&
        e.key === 'Escape' &&
        (e.target as HTMLElement).closest('.ProseMirror') &&
        ![...document.querySelectorAll('[role="listbox"], [role="menu"]')].some((m) => m.checkVisibility()) &&
        (e.preventDefault(), e.stopPropagation(), toggle())
      }
      // A box that got it is done with it here: no shortcut of the document runs on it (a plugin's Mod+Enter).
      onKeyDown={(e) => isExpandKey(e) && e.stopPropagation()}
    >
      <div className="body-bar">
        {!readOnly && <BodyToolbar host={box} vocabulary={vocabulary} />}
        <ExpandButton expanded={expanded} aria-pressed={expanded} onMouseDown={(e) => e.preventDefault()} onClick={toggle} />
      </div>
      <PortableDocEditor type={type} id={id} field={field} deferForWake={readOnly ? undefined : deferForWake} vocabulary={vocabulary} labelledBy={`${field}-label`} editable={!readOnly} commentsTitle={title} openDoc={openDoc} />
      {id && <BlockPresence docId={id} field={field} />}
    </div>
  )
}

const isExpandKey = (e: ReactKeyboardEvent) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.altKey
/** A key from a box of the field's own (Find, a link's address), or from one drawn over it (a comment, a dialog: React hands those keys up too). The canvas's are the text's. */
const inOwnBox = (field: HTMLElement, target: Element) => !field.contains(target) || (!target.closest('.pd-canvas') && target.matches('input, textarea, select'))

/**
 * J11, Sanity's inline body: a text block shows no gutter, a block object (callout, image)
 * offers its menu at its own right edge. The canvas has one shared block handle and does
 * not say which block it is on, so the field marks when the pointer is on a top-level
 * object (`data-hover-object`) and CSS shows the handle there as that object's "…". On the
 * handle or its menu the mark stays.
 */
function markObjectHover(field: HTMLElement, target: Element) {
  if (target.closest('.bp-block-handle, .bp-block-menu')) return
  const doc = target.closest('.ProseMirror')
  let block: Element | null = doc ? target : null
  while (block && block.parentElement !== doc) block = block.parentElement
  // An image or object card (canvas 1.11.0, 1.12.0) carries its own "…" (Edit, Remove), as Sanity's: no second one.
  const ownMenu = !!block?.querySelector(':scope > .bp-canvas-image-head, :scope > .bp-canvas-object-more')
  field.toggleAttribute('data-hover-object', !!block && !ownMenu && !/^(P|H[1-6]|UL|OL|BLOCKQUOTE)$/.test(block.tagName))
  syncObjectMenu(field)
}

/**
 * The block menu (fixed, in <body>) opens right-aligned to an object's "…": said on <html>
 * (data-bp-object-menu), as `body:has(.body-canvas[data-hover-object]…)` did; that selector had
 * Chrome re-check the whole page on each keystroke's DOM change (lib/html-mark.ts).
 */
const syncObjectMenu = (field: HTMLElement) =>
  document.documentElement.toggleAttribute('data-bp-object-menu', field.hasAttribute('data-hover-object') && !field.hasAttribute('data-expanded'))

/** The body's expand button; its tooltip names the hotkey (J35, Sanity's "Expand editor ⌘ Enter"). */
export function ExpandButton({expanded, ...rest}: {expanded: boolean} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const t = useT()
  const label = expanded ? t('Collapse editor') : t('Expand editor')
  const {anchor, tip} = useTip(() => (
    <span className="tip-line">
      {label}
      <span className="keys">
        <kbd>{modKey()}</kbd>
        <kbd>Enter</kbd>
      </span>
    </span>
  ))
  return (
    <button type="button" className="icon-btn body-expand" aria-label={label} aria-keyshortcuts="Control+Enter Meta+Enter" data-tip-side="top" {...rest} {...anchor}>
      {expanded ? <Collapse /> : <Expand />}
      {tip}
    </button>
  )
}

// Caret moves kept while the body wakes (they start with MOVE, which no typed text can):
// as Selection.modify takes them.
const MOVE = '\u0000'
const BACKSPACE = `${MOVE}backspace`
const MOVES: Record<string, [direction: 'forward' | 'backward', unit: 'character' | 'line' | 'lineboundary']> = {
  [`${MOVE}end`]: ['forward', 'lineboundary'],
  [`${MOVE}home`]: ['backward', 'lineboundary'],
  [`${MOVE}right`]: ['forward', 'character'],
  [`${MOVE}left`]: ['backward', 'character'],
  [`${MOVE}down`]: ['forward', 'line'],
  [`${MOVE}up`]: ['backward', 'line'],
}
/** The kept caret move for a key: End and Home (Cmd+Right and Cmd+Left on a Mac), the arrows. */
function caretMove(e: KeyboardEvent) {
  if (e.shiftKey) return null
  const line = e.metaKey && !e.ctrlKey
  if (e.key === 'End' || (line && e.key === 'ArrowRight')) return `${MOVE}end`
  if (e.key === 'Home' || (line && e.key === 'ArrowLeft')) return `${MOVE}home`
  if (e.metaKey || e.ctrlKey) return null
  const arrow = {ArrowRight: 'right', ArrowLeft: 'left', ArrowDown: 'down', ArrowUp: 'up'}[e.key]
  return arrow ? `${MOVE}${arrow}` : null
}

/** The block (data-bp-id) and text offset under a point in the read-only body. */
function clickedAt(x: number, y: number) {
  const range = document.caretRangeFromPoint(x, y)
  const block = range?.startContainer.parentElement?.closest<HTMLElement>('[data-bp-id]')
  if (!range || !block) return null
  const before = document.createRange()
  before.setStart(block, 0)
  before.setEnd(range.startContainer, range.startOffset)
  return {block: block.dataset.bpId!, offset: before.toString().length}
}

/** The text node and offset `offset` characters into `el`. */
function caretIn(el: HTMLElement | null, offset: number): {node: Node; offset: number} | null {
  if (!el) return null
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let left = offset
  let last: Text | null = null
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    if (left <= n.length) return {node: n, offset: left}
    left -= n.length
    last = n
  }
  return last ? {node: last, offset: last.length} : {node: el, offset: 0}
}

/** Where an expanded body sits: flush over its document pane's body (Sanity's), kept in step as it resizes. */
export function useExpandArea(box: RefObject<HTMLDivElement | null>, on: boolean) {
  const [area, setArea] = useState<CSSProperties>()
  useLayoutEffect(() => {
    if (!on) return
    const pane = box.current?.closest('.pane-body')
    if (!pane) return
    const place = () => {
      const r = pane.getBoundingClientRect()
      setArea({position: 'fixed', top: r.top, left: r.left, width: r.width, height: r.height, zIndex: 40})
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(pane)
    addEventListener('resize', place)
    return () => (ro.disconnect(), removeEventListener('resize', place))
  }, [on, box])
  return area
}

/** J07: who else has their caret in this field. */
function FieldPresenceHere({path}: {path: string}) {
  const docId = useContext(DocIdContext)
  return docId ? <FieldPresence docId={docId} path={path} /> : null
}
