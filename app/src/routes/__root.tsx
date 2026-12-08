import {useEffect, type ReactNode} from 'react'
import type {QueryClient} from '@tanstack/react-query'
import type {ScopeRef} from '../router'
import {HeadContent, Outlet, Scripts, createRootRouteWithContext} from '@tanstack/react-router'
import appCss from '../styles.css?url'
import orderCss from '../order-rows.css?url'
import incomingCss from '../incoming-input.css?url'
import ptChangesCss from '../pt-changes.css?url'
import ptOneLineCss from '../pt-one-line.css?url'
import translationsCss from '../translations.css?url'
import codeInputCss from '../code-input.css?url'
import tableInputCss from '../table-input.css?url'
import dashboardCss from '../dashboard.css?url'
import bulkCss from '../bulk-actions.css?url'
import membersCss from '../members.css?url'
import barkifactsCss from '../barkifacts.css?url'
import loginCss from '../login.css?url'
import {IconTips} from '../components/Tip'
import {ToastHost} from '../components/Toasts'
import {SessionGate} from '../components/SessionGate'
import {useAnnouncer} from '../lib/announce'
import {THEME_BOOT} from '../lib/theme'
import {studioName} from '../lib/studio-name'
import {EARLY_CLICKS, releaseEarlyClicks} from '../lib/hydrated'
import {watchRequests} from '../lib/request-timings'
import {currentScopeQuery} from '../lib/scope-switch'
import {serverNowQuery} from '../lib/now'
import {LocaleProvider, localeQuery} from '../lib/i18n'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {withinBudget} from '../lib/ssr-budget'
import {madeBySession, meQuery} from '../lib/session'
import {asksAgain} from '../lib/me-query'
import studio from '../studio.config'
// Preloaded so text doesn't reflow (a layout shift) when the font arrives late.
import interLatin from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url'

export const Route = createRootRouteWithContext<{queryClient: QueryClient; scope: ScopeRef}>()({
  // The navbar's workspace / dataset label, in the server render: fetched in the
  // browser it arrived late and pushed the buttons after it 209 px (a layout shift, J21 F2).
  // B01: the workspace's language too, so the server render is already in it.
  // The server's render time too, for relative times that hydrate as rendered (lib/now.ts).
  // Nothing is returned: a fresh value on every navigation re-rendered the whole app (F2).
  // The locale is a Barkpark read: on the server it gets 1 s (lib/ssr-budget), else the page
  // renders in English and the browser asks again (task-f2bc22f7401aae9e).
  loader: async ({context}) =>
    void (await Promise.all([
      context.queryClient.ensureQueryData(currentScopeQuery),
      typeof window === 'undefined' ? withinBudget(context.queryClient, localeQuery, 1000, () => ({locale: 'en' as const, provisional: true as const})) : context.queryClient.ensureQueryData(localeQuery),
      context.queryClient.ensureQueryData(serverNowQuery),
    ])),
  head: () => ({
    meta: [
      {charSet: 'utf-8'},
      {name: 'viewport', content: 'width=device-width, initial-scale=1'},
      {title: studioName},
    ],
    links: [
      {rel: 'icon', href: 'data:,'},
      {rel: 'preload', href: interLatin, as: 'font', type: 'font/woff2', crossOrigin: 'anonymous'},
      {rel: 'stylesheet', href: appCss},
      {rel: 'stylesheet', href: orderCss},
      {rel: 'stylesheet', href: incomingCss},
      {rel: 'stylesheet', href: ptChangesCss},
      {rel: 'stylesheet', href: ptOneLineCss},
      {rel: 'stylesheet', href: translationsCss},
      {rel: 'stylesheet', href: codeInputCss},
      {rel: 'stylesheet', href: tableInputCss},
      {rel: 'stylesheet', href: dashboardCss},
      {rel: 'stylesheet', href: bulkCss},
      {rel: 'stylesheet', href: membersCss},
      {rel: 'stylesheet', href: barkifactsCss},
      {rel: 'stylesheet', href: loginCss},
    ],
  }),
  component: () => (
    <RootDocument>
      <Outlet />
    </RootDocument>
  ),
})

/** J47: the always-present polite region lib/announce.ts speaks through. */
function Announcer() {
  const text = useAnnouncer()
  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="announcer">
      {text}
    </div>
  )
}

function RootDocument({children}: {children: ReactNode}) {
  // A page that never marks itself hydrated (health, error screens) still gets its held clicks.
  useEffect(() => void setTimeout(releaseEarlyClicks, 1000), [])
  // Help > Diagnostics' request timings, kept from the start (the browser's buffer drops them).
  useEffect(watchRequests, [])
  const localeData = useQuery(localeQuery).data ?? {locale: 'en' as const}
  const locale = localeData.locale
  // The server render stood in for a late Barkpark (lib/ssr-budget): the browser asks now.
  const qc = useQueryClient()
  useEffect(() => {
    if (localeData.provisional) void qc.invalidateQueries({queryKey: localeQuery.queryKey})
    // Or a role rule waits on the person, and the answer came with the server render, not from this
    // browser's own ask (lib/me-query.ts): one ask, right away. With no role rule, nothing more.
    if (asksAgain(qc.getQueryData(meQuery.queryKey), madeBySession, studio.form?.conditions)) void qc.invalidateQueries({queryKey: meQuery.queryKey})
  }, [])
  return (
    // data-theme is set by THEME_BOOT before hydration; React must not fight it.
    <html lang={locale === 'nb-NO' ? 'nb' : 'en'} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{__html: THEME_BOOT}} />
        <script dangerouslySetInnerHTML={{__html: EARLY_CLICKS}} />
        <HeadContent />
      </head>
      <body>
        <LocaleProvider data={localeData}>
          <SessionGate>{children}</SessionGate>
          <ToastHost />
          <IconTips />
          <Announcer />
        </LocaleProvider>
        <Scripts />
      </body>
    </html>
  )
}
