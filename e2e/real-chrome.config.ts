import base from './playwright.config'

// Seven fixes in the installed Google Chrome with its sandbox on, on Linux:
//   E2E_PROD=1 node --env-file=../.env node_modules/@playwright/test/cli.js test --config real-chrome.config.ts
// Ours only, against the production build (build the app first); its server is started here.
// The sandbox is asked for by name, not left to a default. Chrome will not run sandboxed as
// root, so root stops here.
if (process.getuid?.() === 0) throw new Error('real-chrome.config: run as an ordinary user. As root, Chrome only starts with its sandbox off.')

const webServers = Array.isArray(base.webServer) ? base.webServer : base.webServer ? [base.webServer] : []

export default {
  ...base,
  testMatch: [
    'journeys/link-search-pending.spec.ts', // #1885
    'journeys/ref-create-in-item.spec.ts', // #1868
    'journeys/array-move-live.spec.ts', // #1882
    'journeys/table-remove-row-live.spec.ts', // #1883
    'journeys/dialog-layers.spec.ts', // #1854
    'journeys/reply-retry.spec.ts', // #1884
    'journeys/translation-delete-refused.spec.ts', // #1880
  ],
  // They are @local: outside CI's time budget (QUALITY.md rule 5), so CI's own filter leaves them out.
  grepInvert: /@baseline|@evidence/,
  // Every test runs and is told as it went: no retry, no stop at the first failures.
  forbidOnly: true,
  retries: 0,
  maxFailures: 0,
  timeout: 60_000,
  globalTimeout: 0,
  reporter: [['list']],
  // The studio's own server is the last one (as in studio-react-body.config.ts).
  webServer: webServers.slice(-1),
  projects: base.projects?.filter((project) => project.name === 'studio'),
  // channel 'chrome': the installed google-chrome-stable, not a downloaded browser.
  use: {...base.use, channel: 'chrome', launchOptions: {chromiumSandbox: true}},
}
