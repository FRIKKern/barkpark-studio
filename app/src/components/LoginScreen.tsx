import {useEffect, useState, type MouseEvent, type ReactNode} from 'react'
import {useQuery} from '@tanstack/react-query'
import {useT} from '../lib/i18n'
import {meQuery} from '../lib/session'
import {studioName} from '../lib/studio-name'
import {brand, brandStyle} from '../lib/brand'

/**
 * The sign-in page's frame (/login and SessionGate): the Vigelandsparken scene fills the page
 * (assets/vigeland-*.svg, drawn by scripts/vigeland-scene.mjs) and a card with the studio's
 * name (VITE_STUDIO_TITLE) and the sign-in form sits on it. Presentation only: how the editor
 * signs in stays in SignInForm and server/auth.ts. login.css draws it.
 */
export function LoginScreen({children}: {children: ReactNode}) {
  const t = useT()
  // A logo with no dark version keeps the card on its light ground, so the logo reads as it is.
  const lightCard = !!brand.logo && !brand.logoDark
  return (
    <main className="login sign-in-page" style={brandStyle(brand)} data-brand={brand.ink ? '' : undefined} data-light-card={lightCard || undefined}>
      {brand.fontCss && <link rel="stylesheet" href={brand.fontCss} precedence="default" />}
      <div className="sign-in-card">
        <div className="sign-in-inner">
          {children}
          {studioName !== 'Barkpark Studio' && !brand.hideCredit && (
            <p className="sign-in-foot">
              {brand.logo && <span className="sign-in-foot-mark" aria-hidden="true" />}
              {t('Made with Barkpark Studio')}
            </p>
          )}
        </div>
      </div>
    </main>
  )
}

/** The card's head: the deployment's logo or Barkpark Studio's mark, the studio's name and one line on how to sign in here. */
export function LoginHeading() {
  const t = useT()
  const {data: me} = useQuery(meQuery)
  const lede = me?.signIn === 'sso' ? t('You sign in with your organization and come back here.') : me?.signIn === 'account' ? t('Sign in with your Barkpark account.') : undefined
  return (
    <header className="sign-in-head">
      {brand.logo ? (
        <span className="sign-in-logo">
          <img className={brand.logoDark ? 'sign-in-logo-light' : undefined} src={brand.logo} alt={brand.name ?? ''} />
          {brand.logoDark && <img className="sign-in-logo-dark" src={brand.logoDark} alt={brand.name ?? ''} />}
        </span>
      ) : (
        <span className="sign-in-mark" aria-hidden="true" />
      )}
      <h1>{studioName}</h1>
      {lede && <p className="sign-in-lede">{lede}</p>}
    </header>
  )
}

/**
 * A link that hands the editor to another sign-in page (SSO or Barkpark Cloud). Once pressed
 * it says it is on its way and ignores a second press. A modified click (a new tab) leaves this
 * page as it is; a page restored from the back-forward cache is ready again.
 */
export function HandoffLink({href, logo, children}: {href: string; logo?: 'microsoft' | string; children: ReactNode}) {
  const t = useT()
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    const back = (e: PageTransitionEvent) => void (e.persisted && setLeaving(false))
    addEventListener('pageshow', back)
    return () => removeEventListener('pageshow', back)
  }, [])
  const press = (e: MouseEvent<HTMLAnchorElement>) => {
    if (leaving) return e.preventDefault()
    if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) setLeaving(true)
  }
  return (
    <a className={logo === 'microsoft' ? 'publish sign-in-cloud sign-in-microsoft' : 'publish sign-in-cloud'} href={href} aria-disabled={leaving || undefined} aria-busy={leaving || undefined} data-leaving={leaving || undefined} onClick={press}>
      {leaving ? <span className="sign-in-spinner" aria-hidden="true" /> : logo === 'microsoft' ? <MicrosoftLogo /> : logo ? <img className="sign-in-provider-logo" src={logo} alt="" /> : null}
      <span>{leaving ? t('Opening sign-in…') : children}</span>
    </a>
  )
}

/** Microsoft's four-square logo, as its sign-in button guidelines draw it: 21 × 21 px. */
function MicrosoftLogo() {
  return (
    <svg className="sign-in-provider-logo" width="21" height="21" viewBox="0 0 21 21" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  )
}
