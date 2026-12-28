// J57: a shortcut in a tooltip, as Sanity draws it: one key cap per key (Ctrl, B). A
// hotkey is written as the canvas binds it, `Mod+B`, where Mod is Cmd on Apple and Ctrl
// elsewhere; `data-tip-keys` carries the keys joined by '+' and IconTips splits them.

/** The Mod key's name on a platform (`navigator.platform`): Cmd on Apple, Ctrl elsewhere. */
export const modFor = (platform: string) => (/Mac|iPhone|iPad/.test(platform) ? 'Cmd' : 'Ctrl')

const here = () => (typeof navigator !== 'undefined' ? navigator.platform : '')

/** A hotkey (`Mod+Shift+s`) as `data-tip-keys` text for a platform (`Ctrl+Shift+S`). */
export function tipKeys(hotkey: string, platform = here()): string {
  return keyCaps(hotkey)
    .map((k) => (k === 'Mod' ? modFor(platform) : k.length === 1 ? k.toUpperCase() : k))
    .join('+')
}

/** `data-tip-keys` text as the caps a tooltip draws: `Shift+Enter` is Shift and Enter. */
export const keyCaps = (keys: string) =>
  keys
    .split('+')
    .map((k) => k.trim())
    .filter(Boolean)

const isApple = (platform: string) => /Mac|iPhone|iPad/.test(platform)
const MODS = new Map(Object.entries({ctrl: 'ctrl', control: 'ctrl', alt: 'alt', option: 'alt', shift: 'shift', meta: 'meta', cmd: 'meta', command: 'meta', mod: 'mod'} as const))

export type KeyEvent = {ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean; metaKey?: boolean; code: string; key?: string}

/**
 * Sanity's action `shortcut` (`Ctrl+Alt+F`, `mod+shift+k`) against a keydown: the same
 * modifiers, no more, and the key by `code` (Option changes `key` on a Mac: Option+F is ƒ).
 */
export function matchesHotkey(hotkey: string, e: KeyEvent, platform = here()): boolean {
  const parts = keyCaps(hotkey).map((k) => k.toLowerCase())
  const want = {ctrl: false, alt: false, shift: false, meta: false}
  let key = ''
  for (const p of parts) {
    const mod = MODS.get(p)
    if (mod === 'mod') want[isApple(platform) ? 'meta' : 'ctrl'] = true
    else if (mod) want[mod] = true
    else key = p === 'esc' ? 'escape' : p
  }
  if (!key || want.ctrl !== !!e.ctrlKey || want.alt !== !!e.altKey || want.shift !== !!e.shiftKey || want.meta !== !!e.metaKey) return false
  if (/^[a-z]$/.test(key)) return e.code === `Key${key.toUpperCase()}`
  if (/^[0-9]$/.test(key)) return e.code === `Digit${key}`
  return e.code.toLowerCase() === key || e.key?.toLowerCase() === key
}

/**
 * The Enter that accepts an input method's word (Japanese, Chinese, Korean): not the field's to act on.
 * Safari sends it just after the composition ended, known only by its key code 229.
 */
export const acceptsWord = (e: {key: string; keyCode: number; nativeEvent: {isComposing: boolean}}) => e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)

/** A shortcut's key caps as the menu draws them: `mod+alt+f` is Cmd, Option, F on a Mac. */
export function shortcutCaps(hotkey: string, platform = here()): string[] {
  return keyCaps(hotkey).map((k) => {
    const mod = MODS.get(k.toLowerCase())
    if (mod === 'mod') return modFor(platform)
    if (mod === 'alt') return isApple(platform) ? 'Option' : 'Alt'
    if (mod) return {ctrl: 'Ctrl', shift: 'Shift', meta: 'Cmd'}[mod]
    return k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1)
  })
}
