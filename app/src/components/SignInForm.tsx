import {useState, type ReactNode} from 'react'
import {useQuery} from '@tanstack/react-query'
import {useRouterState} from '@tanstack/react-router'
import {devSignIn, meQuery, requestPasswordReset, signInWithAccount} from '../lib/session'
import {useT} from '../lib/i18n'
import {announceSession} from '../lib/session-channel'
import {useScopedHref} from './PaneLink'
import {HandoffLink} from './LoginScreen'
import {brand} from '../lib/brand'

/**
 * The sign-in fields (server/auth.ts says which way in): a Barkpark account's email and
 * password, then its six-digit code when Barkpark asks for one (J67); or, with dev
 * sign-in, an email only. `onSignedIn` runs once the session holds. Used by /login and
 * by J48's sign-in-again dialog, so both ask the same way.
 */
export function SignInForm({idPrefix, className, heading, above, redirect, autoFocus, onSignedIn, children}: {idPrefix?: string; className?: string; heading: ReactNode; above?: ReactNode; redirect?: string; autoFocus?: boolean; onSignedIn: () => Promise<void> | void; children: (busy: boolean) => ReactNode}) {
  const t = useT()
  const {data: me} = useQuery(meQuery)
  const here = useRouterState({select: (s) => s.location.href})
  const scoped = useScopedHref()
  const dev = me?.signIn === 'dev'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [askCode, setAskCode] = useState(false)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  // Forgot password (Sanity's link under the password): 'ask' for the address, 'sent' after.
  const [reset, setReset] = useState<'ask' | 'sent'>()
  const id = (name: string) => (idPrefix ? `${idPrefix}-${name}` : name)
  const sendReset = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const r = await requestPasswordReset({data: {email}})
      if (r.ok) setReset('sent')
      else setError(t('Barkpark could not be reached. Try again.'))
    } finally {
      setBusy(false)
    }
  }
  const back = () => (setReset(undefined), setError(undefined))
  // SSO only (STUDIO_SIGN_IN=sso): the identity provider asks for the password, never this form.
  // Back here (or to `redirect`) once signed in (routes/auth/cloud/callback.ts).
  if (me?.signIn === 'sso')
    return (
      <div className={className}>
        {heading}
        {above}
        <HandoffLink href={`/auth/cloud/start?redirect=${encodeURIComponent(scoped(redirect ?? here))}`} logo={brand.ssoLogo}>
          {brand.ssoProvider ? t('Sign in with {provider}', {provider: brand.ssoProvider}) : t('Sign in with your work account')}
        </HandoffLink>
      </div>
    )
  if (reset)
    return (
      <form
        className={className}
        onSubmit={(e) => {
          e.preventDefault()
          void sendReset()
        }}
      >
        {heading}
        <h2 className="sign-in-sub">{t('Reset your password')}</h2>
        {reset === 'ask' ? (
          <>
            <p className="sign-in-note">{t('We will email you a link to set a new password.')}</p>
            <label htmlFor={id('reset-email')}>{t('Your email')}</label>
            <input id={id('reset-email')} className="input" type="email" autoComplete="username" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} />
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            <button className="publish" disabled={busy}>
              {busy ? t('Sending…') : t('Send reset link')}
            </button>
          </>
        ) : (
          <p className="sign-in-note" role="status">
            {t('If {email} has an account, a link to reset its password is on its way. Set a new password there, then sign in here with it.', {email: email.trim()})}
          </p>
        )}
        <button type="button" className="btn-text sign-in-back" onClick={back}>
          {t('Back to sign in')}
        </button>
      </form>
    )
  const submit = async () => {
    setBusy(true)
    setError(undefined)
    try {
      if (dev) await devSignIn({data: {email}})
      else {
        const r = await signInWithAccount({data: {email, password, code: askCode ? code : undefined}})
        if (!r.ok) {
          // Barkpark asks for the account's second factor: ask for it, keep what was typed.
          if (r.code === 'mfa_required' && !askCode) return setAskCode(true)
          setPassword('')
          return setError(r.code === 'invalid_credentials' ? t('The email or password is incorrect.') : r.code === 'mfa_required' ? t('That code is not right. Try the current one.') : r.message)
        }
      }
      setPassword('')
      announceSession()
      await onSignedIn()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      {heading}
      {!dev && above}
      {dev && <p className="dev-badge">{t('Dev sign-in — no password. Never enabled in a production build.')}</p>}
      <label htmlFor={id('email')}>{t('Your email')}</label>
      <input id={id('email')} className="input" type="email" autoComplete="username" list={dev ? 'editors' : undefined} autoFocus={autoFocus} required value={email} onChange={(e) => setEmail(e.target.value)} />
      {dev && (
        <datalist id="editors">
          {['a', 'b', 'c', 'd'].map((x) => (
            <option key={x} value={`studio-editor-${x}@example.com`} />
          ))}
        </datalist>
      )}
      {!dev && (
        <>
          <label htmlFor={id('password')}>{t('Password')}</label>
          <input id={id('password')} className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="button" className="btn-text sign-in-forgot" onClick={() => (setReset('ask'), setError(undefined), setPassword(''))}>
            {t('Forgot password?')}
          </button>
        </>
      )}
      {askCode && (
        <>
          <label htmlFor={id('code')}>{t('Code from your authenticator app')}</label>
          <input id={id('code')} className="input" inputMode="numeric" autoComplete="one-time-code" autoFocus required value={code} onChange={(e) => setCode(e.target.value)} />
        </>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {children(busy)}
    </form>
  )
}
