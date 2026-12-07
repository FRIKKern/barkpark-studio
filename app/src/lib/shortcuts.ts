// Help > Keyboard shortcuts: the studio's shortcuts in one table, as the components bind them.
// Keys are written as lib/hotkeys writes them: Mod is Cmd on Apple and Ctrl elsewhere; Ctrl
// stays Ctrl (Sanity's document shortcuts use the Control key on a Mac too) and Alt reads
// Option on Apple, as the document menu's chips do.
import {keyCaps, modFor} from './hotkeys.ts'

export type Shortcut = {keys: string; label: string}
export type ShortcutGroup = {title: string; shortcuts: Shortcut[]}

export const SHORTCUTS: ShortcutGroup[] = [
  {
    title: 'Global',
    shortcuts: [
      {keys: 'Mod+K', label: 'Search'},
      {keys: 'Mod+S', label: 'Your work is saved automatically'},
    ],
  },
  {
    title: 'Document',
    shortcuts: [
      {keys: 'Ctrl+Alt+P', label: 'Publish'},
      {keys: 'Ctrl+Alt+I', label: 'Inspect'},
      {keys: 'Ctrl+Alt+O', label: 'Open preview'},
      {keys: 'Ctrl+Alt+D', label: 'Delete'},
    ],
  },
  {
    title: 'Editing',
    shortcuts: [
      {keys: 'Mod+Enter', label: 'Expand editor'},
      {keys: 'Mod+Alt+M', label: 'Comment on the selected text'},
    ],
  },
  {
    title: 'Tools',
    shortcuts: [
      {keys: 'Mod+Enter', label: 'Fetch in Vision'},
      {keys: '/', label: 'Search media'},
    ],
  },
]

const apple = (platform: string) => modFor(platform) === 'Cmd'

/** A shortcut's key caps on a platform: `Mod+Alt+M` is Cmd, Option, M on a Mac. */
export function shortcutCaps(keys: string, platform: string): string[] {
  return keyCaps(keys).map((k) => (k === 'Mod' ? modFor(platform) : k === 'Alt' && apple(platform) ? 'Option' : k.length === 1 ? k.toUpperCase() : k))
}

/** A shortcut as `aria-keyshortcuts` names it: `Mod+K` is `Control+K Meta+K`. */
export function ariaKeys(keys: string): string {
  const name = (k: string) => (k === 'Ctrl' ? 'Control' : k.length === 1 ? k.toUpperCase() : k)
  const caps = keyCaps(keys)
  const one = (mod: string) => caps.map((k) => (k === 'Mod' ? mod : name(k))).join('+')
  return caps.includes('Mod') ? `${one('Control')} ${one('Meta')}` : one('')
}
