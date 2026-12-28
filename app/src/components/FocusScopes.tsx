import {useCallback, useLayoutEffect, useState, type CSSProperties, type HTMLAttributes, type ReactNode, type RefObject} from 'react'
import {createPortal} from 'react-dom'
import {useFocusScope} from '../lib/focus-scope'

// The two shapes J43 needs, so every dialog and menu behaves the same: render one
// only while it is open (that's when it learns who opened it).

type DivProps = HTMLAttributes<HTMLDivElement> & {children: ReactNode; onClose: () => void}

/**
 * Sanity's menus open centred on their button and shift to stay 4 px inside the window (and
 * inside the pane, which clips ours).
 */
function centre(el: HTMLElement) {
  el.style.removeProperty('translate')
  const r = el.getBoundingClientRect()
  const right = Math.min(document.documentElement.clientWidth, el.closest('.pane')?.getBoundingClientRect().right ?? Infinity) - 4
  const shift = Math.max(Math.min(0, right - r.right), 4 - r.left)
  if (shift) el.style.translate = `calc(-50% + ${shift}px) 0`
}

/** Centred, would it run past the window or its pane (4 px kept)? */
const overflows = (el: HTMLElement) => {
  const r = el.getBoundingClientRect()
  const right = Math.min(document.documentElement.clientWidth, el.closest('.pane')?.getBoundingClientRect().right ?? Infinity) - 4
  return r.right > right || r.left < 4
}

/**
 * A menu popover: arrow keys move, Escape and Tab close, focus returns to its button. `centered`: under its
 * button's middle, as Sanity's. `sideways`: where centring won't fit, to the button's left, centred on it
 * (Sanity's array item and reference menus on a phone); otherwise a centred menu is kept inside.
 */
export function MenuPopover({onClose, focusMenu, centered = false, sideways = false, className = 'popover menu', children, ...rest}: DivProps & {focusMenu?: boolean; centered?: boolean; sideways?: boolean}) {
  const scope = useFocusScope<HTMLDivElement>({menu: true, focusMenu, onDismiss: onClose})
  const ref = useCallback(
    (el: HTMLDivElement | null) => {
      scope(el)
      if (!centered || !el) return
      if (sideways && overflows(el)) el.dataset.side = 'left'
      else centre(el)
    },
    [scope, centered, sideways],
  )
  // A menu is named after the button that opened it (J47: "Document actions, menu"), unless named here.
  const [named] = useState(() => (rest['aria-label'] || rest['aria-labelledby'] || typeof document === 'undefined' ? undefined : nameOf(document.activeElement)))
  return (
    <div ref={ref} className={centered ? `${className} centered` : className} role="menu" aria-label={named} {...rest}>
      {children}
    </div>
  )
}

// The opener only (Safari leaves focus on the page when a button is clicked).
const nameOf = (el: Element | null) => (el?.matches('button, [role="button"], [aria-haspopup]') ? el.getAttribute('aria-label') || el.textContent?.trim() || undefined : undefined)

/** A dialog (modal or popover confirm): Tab stays inside, Escape closes, focus returns to its opener. */
export function DialogBox({onClose, children, ...rest}: DivProps) {
  const scope = useFocusScope<HTMLDivElement>({trap: true, onDismiss: onClose})
  return (
    <div ref={scope} role="dialog" {...rest}>
      {children}
    </div>
  )
}

/**
 * Draw a field's dialog over its document's form, as Sanity does (its document panel
 * portal): between the title bar and the footer, which stay as they are. Not inside the
 * field (a field is `position: relative`, so an absolute backdrop would stop at its
 * edges). Outside a form, over the whole pane; in the Tasks sidebar (a task's comments),
 * over the sidebar; in Compare versions, over the comparison. What is drawn on the page itself
 * (a comment's composer: PageLayer) has none of these around it: over the page, never nowhere.
 * Children render once it is found.
 */
export function PaneOverlay({children, whole = false}: {children: ReactNode; whole?: boolean}) {
  const [pane, setPane] = useState<HTMLElement | null>(null)
  // `whole`: the whole pane, header and footer too (signing in again: nothing acts meanwhile).
  const anchor = useCallback((el: HTMLSpanElement | null) => setPane(el && ((!whole && el.closest<HTMLElement>('.doc-main')) || el.closest<HTMLElement>('.pane.doc, .tasks-panel, .compare-backdrop') || el.ownerDocument.body)), [whole])
  return (
    <>
      <span ref={anchor} hidden />
      {pane && createPortal(children, pane)}
    </>
  )
}

type LayerBox = {className: string; style: CSSProperties}
/**
 * What a comment draws on the page itself, outside the form: "Add comment" by a selection, and the
 * composer in its `box`. Compare versions lies over the page, so from inside it they are drawn in
 * its layer instead, and the composer's question with them (PaneOverlay looks from there).
 */
export function PageLayer({box, children}: {box?: LayerBox; children: ReactNode}) {
  const [page, setPage] = useState<HTMLElement | null>(null)
  const anchor = useCallback((el: HTMLSpanElement | null) => setPage(el && (el.closest<HTMLElement>('.compare-backdrop') ?? el.ownerDocument.body)), [])
  const Box = page?.matches('.compare-backdrop') ? TabStays : 'div'
  return (
    <>
      <span ref={anchor} hidden />
      {page && createPortal(box ? <Box {...box}>{children}</Box> : children, page)}
    </>
  )
}
/** Over the comparison Tab stays in the composer: its next stop would be in the studio underneath, where nobody sees the focus. */
function TabStays(props: LayerBox & {children: ReactNode}) {
  return <div ref={useFocusScope<HTMLDivElement>({trap: true})} {...props} />
}

/**
 * J28: a menu drawn over the toasts, as Sanity's popovers are. A document pane is its
 * own stacking context (its `container` query), so a menu inside it stays under the
 * toast stack whatever its z-index. This draws the menu in <body>, in a fixed box
 * over its button's own box, so the menu's CSS places it exactly as before. The box
 * lets the pointer through to the button; the menu takes it back.
 * The box follows nothing: it closes on resize (the footer itself does not move).
 */
export function AnchoredLayer({anchor, className, onClose, children}: {anchor: RefObject<HTMLElement | null>; className?: string; onClose: () => void; children: ReactNode}) {
  const [box, setBox] = useState<DOMRect | null>(null)
  useLayoutEffect(() => {
    const wrap = anchor.current?.parentElement
    if (wrap) setBox(wrap.getBoundingClientRect())
    window.addEventListener('resize', onClose)
    return () => window.removeEventListener('resize', onClose)
  }, [anchor, onClose])
  if (!box) return null
  return createPortal(
    <div className={className} style={{position: 'fixed', zIndex: 60, left: box.left, top: box.top, width: box.width, height: box.height, pointerEvents: 'none'}}>
      {children}
    </div>,
    document.body,
  )
}
