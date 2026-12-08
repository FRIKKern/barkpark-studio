import {useEffect, useState, type MouseEvent, type ReactNode} from 'react'
import {useQuery} from '@tanstack/react-query'
import {useT} from '../lib/i18n'
import {meQuery} from '../lib/session'
import {studioName} from '../lib/studio-name'
// Barkpark Studio's pixel mark: docs/brand/mark.svg, copied beside the scene by scripts/vigeland-scene.mjs.
import markUrl from '../assets/mark.svg?url'

/**
 * The sign-in page's frame (/login and SessionGate): the Vigelandsparken scene fills the page
 * (assets/vigeland-*.svg, drawn by scripts/vigeland-scene.mjs) and a card with the studio's
 * name (VITE_STUDIO_TITLE) and the sign-in form sits on it. Presentation only: how the editor
 * signs in stays in SignInForm and server/auth.ts. login.css draws it.
 */
export function LoginScreen({children}: {children: ReactNode}) {
  const t = useT()
  return (
    <main className="login sign-in-page">
      <div className="sign-in-card">
        <div className="sign-in-inner">
          {children}
          {studioName !== 'Barkpark Studio' && <p className="sign-in-foot">{t('Made with Barkpark Studio')}</p>}
        </div>
      </div>
    </main>
  )
}

/** The card's head: the mark, the studio's name and one line on how to sign in here. */
export function LoginHeading() {
  const t = useT()
  const {data: me} = useQuery(meQuery)
  const lede = me?.signIn === 'sso' ? t('You sign in with your organization and come back here.') : me?.signIn === 'account' ? t('Sign in with your Barkpark account.') : undefined
  return (
    <header className="sign-in-head">
      <img className="sign-in-mark" src={markUrl} alt="" width={40} height={40} />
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
export function HandoffLink({href, children}: {href: string; children: ReactNode}) {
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
    <a className="publish sign-in-cloud" href={href} aria-disabled={leaving || undefined} aria-busy={leaving || undefined} data-leaving={leaving || undefined} onClick={press}>
      {leaving && <span className="sign-in-spinner" aria-hidden="true" />}
      <span>{leaving ? t('Opening sign-in…') : children}</span>
    </a>
  )
}
