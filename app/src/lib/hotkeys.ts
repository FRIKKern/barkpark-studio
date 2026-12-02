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
