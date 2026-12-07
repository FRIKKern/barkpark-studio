/**
 * Where keyboard focus goes back to when a document inspector (Validation, Comments, History,
 * Review changes, Incoming references) closes: the control that opened it, as Sanity's do.
 * Without it the focused Close button unmounts and focus drops to the page (QUALITY F13).
 */
export type FocusTarget = {
  isConnected: boolean
  focus: () => void
  getAttribute: (name: string) => string | null
}

/**
 * The opener to remember when an inspector opens, from the element focused at that moment.
 * A menu item unmounts with its menu, so a menu's item hands back its menu button; nothing
 * focused (the page itself) does the same.
 */
export function inspectorOpener<T extends FocusTarget>(active: T | null | undefined, menuButton: T | null | undefined, page?: unknown): T | null {
  if (!active || active === page) return menuButton ?? null
  if (active.getAttribute('role')?.startsWith('menuitem')) return menuButton ?? null
  return active
}

/** On close: the remembered opener while it is still on the page, else the document actions button. */
export function inspectorReturn<T extends FocusTarget>(opener: T | null | undefined, fallback: T | null | undefined): T | null {
  if (opener?.isConnected) return opener
  return fallback?.isConnected ? fallback : null
}
