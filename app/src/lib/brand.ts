// A deployment's own look on the sign-in page (docs/DEPLOY.md, "Brand"). Every value is a
// VITE_* build variable, so the generic studio names no organization. A value that is not
// the shape asked for is ignored: these strings reach CSS and <img src>, never as markup.

type Env = Record<string, string | undefined>

const hex = (v?: string) => (v && /^#[0-9a-f]{3,8}$/i.test(v.trim()) ? v.trim() : undefined)
/** An https: URL or a path on this studio, with nothing that could close a CSS url(). */
const link = (v?: string) => {
  const s = v?.trim()
  return s && (/^https:\/\/[^\s"'()\\]+$/.test(s) || /^\/[^\s"'()\\]*$/.test(s)) ? s : undefined
}
/** A font-family list: names, quotes, commas and spaces only. */
const family = (v?: string) => (v && /^[\w\s"',-]+$/.test(v.trim()) ? v.trim() : undefined)
const text = (v?: string) => v?.trim().slice(0, 80) || undefined

export type Brand = ReturnType<typeof brandOf>

export function brandOf(env: Env) {
  const ssoLogo = env.VITE_STUDIO_SSO_LOGO?.trim() === 'microsoft' ? ('microsoft' as const) : link(env.VITE_STUDIO_SSO_LOGO)
  return {
    /** The organization's logo on the card, in place of Barkpark Studio's mark; its name is the alt text. */
    logo: link(env.VITE_STUDIO_BRAND_LOGO),
    logoDark: link(env.VITE_STUDIO_BRAND_LOGO_DARK),
    name: text(env.VITE_STUDIO_BRAND_NAME),
    /** Text and button colour, and the card's ground, in light and dark. */
    ink: hex(env.VITE_STUDIO_BRAND_INK),
    inkDark: hex(env.VITE_STUDIO_BRAND_INK_DARK),
    paper: hex(env.VITE_STUDIO_BRAND_PAPER),
    paperDark: hex(env.VITE_STUDIO_BRAND_PAPER_DARK),
    font: family(env.VITE_STUDIO_BRAND_FONT),
    headingFont: family(env.VITE_STUDIO_BRAND_HEADING_FONT),
    /** A stylesheet with the fonts' @font-face rules, hosted by whoever holds their licence. */
    fontCss: link(env.VITE_STUDIO_BRAND_FONT_CSS),
    /** The SSO button: "Sign in with <provider>", with the provider's logo. */
    ssoProvider: text(env.VITE_STUDIO_SSO_PROVIDER),
    ssoLogo,
    /** VITE_STUDIO_HIDE_CREDIT=1: no "Made with Barkpark Studio" under the card. */
    hideCredit: env.VITE_STUDIO_HIDE_CREDIT?.trim() === '1',
  }
}

export const brand = brandOf((import.meta as {env?: Env}).env ?? {})

/** The CSS variables login.css reads; a value left out keeps BarkUI's neutral look. */
export function brandStyle(b: Brand): Record<string, string> {
  const vars: Record<string, string | undefined> = {
    '--brand-ink': b.ink,
    '--brand-ink-dark': b.inkDark,
    '--brand-paper': b.paper,
    '--brand-paper-dark': b.paperDark,
    '--brand-font': b.font,
    '--brand-heading-font': b.headingFont,
  }
  return Object.fromEntries(Object.entries(vars).filter((e): e is [string, string] => !!e[1]))
}
