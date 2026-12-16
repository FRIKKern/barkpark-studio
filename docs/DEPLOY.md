# Deploying the studio

One app, two hosts. A client deployment is configured by environment variables alone:
no fork of `app/src/studio.config.tsx`. Its desk and types live in Barkpark (a published
`deskStructure` document and the dataset's schemas, [EXTENDING](EXTENDING.md)). Its own
code (rules, templates, actions, inputs) goes in a customer config, [below](#a-customers-studio-config).

| Host | Build | Output | Serve |
|---|---|---|---|
| Your own Node 22 server | `pnpm --dir app build` | `app/dist/` | `pnpm --dir app serve` (`vite preview`, :3000), behind HTTPS with HTTP/2 |
| Vercel | `pnpm --dir app build:vercel` (Nitro's `vercel` preset) | `app/.vercel/output/` | Vercel |

## Environment

Server values are read at run time and never reach the browser. `VITE_*` values are baked
in at build: change one, deploy again. On Vercel a deployment keeps the values it started
with, so any change needs a new deployment.

| Variable | Needed | What |
|---|---|---|
| `BARKPARK_URL` | yes | The Barkpark server, e.g. `https://gyl.barkpark.cloud` |
| `BARKPARK_WORKSPACE` | yes | Workspace slug |
| `BARKPARK_PROJECT`, `BARKPARK_DATASET` | no | Default `default`, `production` |
| `BARKPARK_TOKEN` | yes | The studio's service token: the sign-in screen's language, people pickers, …Rest, and a declared desk's tree (`/v1/structure` needs a read token with a seat in the workspace, Barkpark #24217; the people pickers list members, which needs an admin seat, so with a read token they are empty). Lent only to signed-in editors seated in that workspace. `BARKPARK_SERVICE_TOKEN`, if set, takes this role |
| `STUDIO_SIGN_IN` | no | `account` (production default): editors sign in with their Barkpark account. `sso`: editors sign in only through the instance's SSO (below), with no password form; a `BARKPARK_CLOUD_*` setting stops the studio. `shared`: everyone works as `BARKPARK_TOKEN` |
| `BARKPARK_CLOUD_URL`, `BARKPARK_CLOUD_INSTANCE` | no | Both set (with `account`): the sign-in screen offers **Sign in with Barkpark Cloud** above the password form. The Cloud web app (`https://barkpark.cloud`) and the Cloud id of `BARKPARK_URL`'s instance (`bp barkparks`). Below |
| `STUDIO_SSO_ORG` | with `sso` | The Barkpark organization whose OIDC connection editors sign in with. Below |
| `STUDIO_PUBLIC_URL` | no | The studio's public origin for Cloud or SSO sign-in, when the request's own is not it (a proxy) |
| `STUDIO_SESSION_SECRET` | yes on Vercel | 32+ random characters (`openssl rand -base64 32`) sealing sign-in cookies. Every instance must share it; a Vercel build refuses sign-ins without it |
| `STUDIO_LOCALE` | no | `nb-NO` or `en` forces the interface language; otherwise the workspace's |
| `STUDIO_DESK_ID` | no | The published `deskStructure` document this studio's desk is (default `deskStructure`), e.g. `deskStructure.pensum` for a second studio on the same dataset. Letters, digits, `_ . -`, no `drafts.`; another value is refused: the desk read fails with the reason (the schemas still load). A non-default desk needs Barkpark's `/v1/structure?desk=`; without it the desk shows an error, never the other studio's desk |
| `STUDIO_DATASETS` | no | More places the workspace menu offers, comma-separated: `development` is a dataset in `BARKPARK_WORKSPACE` / `BARKPARK_PROJECT`, `ws/project/dataset` one elsewhere. The menu lists a place only when the editor's token lists it too. Set, or with a `BARKPARK_TOKEN` bound to one dataset, the menu offers only the studio's own place and these; unset with an unbound token, every place the editor's token lists. List only places this deployment's token reads: the desk, the people pickers and the sign-in screen use it. With one place the menu shows no list, only the head and **Manage project** (Barkpark's own `/studio/org-admin`, where the editor signs in to Barkpark itself) |
| `STUDIO_CONFIG` | no | Read at build. `acme` builds `app/src/studios/acme.tsx` in place of the demo config, [below](#a-customers-studio-config) |
| `VITE_STUDIO_TITLE` | no | The studio's name in the navbar and the browser tab |
| `VITE_STUDIO_BRAND_*`, `VITE_STUDIO_SSO_*` | no | The sign-in page's look, below ([Brand](#brand)) |
| `VITE_STUDIO_TOOLS` | no | e.g. `structure,vision`: only these tools, in this order. Ids: `structure`, `dashboard`, `presentation`, `vision`, `media`, `releases`, a config tool's name. Left out, a tool has no navbar entry; `dashboard` left out also answers `/dashboard` with Not Found |
| `VITE_PREVIEW_ORIGIN_OVERRIDE` | no | Swaps the origin of every schema's `desk.preview` template |
| `VITE_FORM_VIEW_TITLE`, `VITE_HIDE_JSON_VIEW=1` | no | The form tab's name; drop the JSON tab |

Never set `STUDIO_DEV_LOGIN` or `BARKPARK_ADMIN_TOKEN` on a deployment: a production build
refuses dev sign-in.

## A customer's studio config

The shipped `app/src/studio.config.tsx` is the demo's: its Stats tool, dashboard, templates,
`Posts by author` and `Editorial` desk items, post rules and actions. A customer's own
(`document.validation`, `document.actions`, `templates`, `form.inputs`, `structure.items`, …)
goes in a file of its own beside the example, same shape (`defineStudio`, `app/src/lib/plugins.ts`):

```sh
cp app/src/studios/example.tsx app/src/studios/acme.tsx   # then edit it
STUDIO_CONFIG=acme pnpm --dir app build                    # or build:vercel, or the repo-root .env
```

That build has `acme.tsx` in every place the studio reads its config, and nothing of the demo
config's: no demo item on the desk, no demo rule, template or action. Unset, the build is the
demo config, unchanged. A name with no such file (lowercase letters, digits, `-`, `_`), or
`STUDIO_CONFIG` set but empty, stops the build with the reason: it never falls back to the
demo config. To build the demo, leave it unset. It is chosen at build, like
`VITE_*`: change it, deploy again. On Vercel set it as an environment variable of the project.
Code: `app/src/lib/studio-select.ts`, test `app/tests/studio-select.vitest.ts`.

## Sign in with Barkpark Cloud

The editor signs in at Barkpark Cloud with the account `bp login` uses, as a member of the
instance's Cloud team. Cloud sends them back to `<studio>/auth/cloud/callback` with a
single-use 60 s ticket, which the studio server trades at `BARKPARK_URL` for the editor's
login session (`POST /v1/auth/login-tickets/exchange`, PKCE-bound). Cloud only returns to a
callback a team admin listed for the instance, once per studio:

```sh
bp barkparks studio-callback add <instance> https://<studio>/auth/cloud/callback
```

The editor needs a seat in `BARKPARK_WORKSPACE` already: without one the sign-in is
refused with "You don't have access to this workspace yet". Password sign-in stays.

## Sign in with the instance's SSO

With `STUDIO_SIGN_IN=sso` the sign-in screen has one button. It sends the editor to
`BARKPARK_URL/v1/auth/oidc/<STUDIO_SSO_ORG>/start`, through the organization's identity
provider (Microsoft Entra ID for Gyldendal), and Barkpark's callback sends them back to
`<studio>/auth/cloud/callback` with a single-use 60 s ticket. The studio server trades it at
`POST /v1/auth/sso/exchange` (PKCE-bound, and bound to the studio's origin) for the editor's
login session. Barkpark returns only to a studio origin listed in its
`BARKPARK_STUDIO_SSO_ORIGINS` (comma-separated origins, `https://<studio>`). The organization's
group mappings decide the editor's seat in `BARKPARK_WORKSPACE`; without one the sign-in is
refused with "You don't have access to this workspace yet".

On a self-hosted instance, a workspace owner or admin signed in to `bp`, or the instance admin
token, mints `BARKPARK_TOKEN` with `bp instance studio-token --workspace <BARKPARK_WORKSPACE>`
(bp 1.26.3 or newer). It prints the `BARKPARK_TOKEN=` line once: a read token with a member seat.
The instance needs Barkpark from 2026-10-27 (5c9263fa5) or later. An older one answers 404:
update it first.

Two editors typing in one paragraph merge on Barkpark from 2026-10-29 (beff58bea) or later: the
studio sends that typing as `diffMatchPatch`. On an older instance, which ignores or refuses the
patch, the studio saves the text as before (a `set`, rebased here on a 412). Nothing to set.

An owner who signs in only through SSO signs `bp` in with the organization's SSO first
(bp 1.26.5 or newer, Barkpark from 2026-10-27, ca119030e, or later), then mints the token
straight into Vercel and signs out. The token is never shown:

```sh
bp login --sso --org <org> -s https://<host>
bp instance studio-token --workspace <ws> -o json | jq -r .token \
  | vercel env add BARKPARK_TOKEN production --sensitive
bp logout -s https://<host>
```

An operator with root on the VM can pass the admin token in `/etc/barkpark/admin-token` as
`BARKPARK_API_TOKEN` instead. When that file is missing, because the VM predates it or the
token was lost, mint a new admin token on the VM with
`sudo /opt/barkpark/api/start.sh admin-token --label "admin (studio)"` (Barkpark
accba3961 or later). It writes the token to that file, mode 600, and its id to
`/etc/barkpark/admin-token.id`, and prints only the id and the path. On Container Apps the
app cannot write `/etc`, so run `/app/bin/admin-token --label "admin (studio)" --file /tmp/admin-token`
in the app's shell. Barkpark's
[Lost the admin token](https://github.com/FRIKKern/barkpark/blob/main/docs/setup/SELF-HOST-UPDATES.md#lost-the-admin-token)
covers both.

List the studio's production origin in `BARKPARK_STUDIO_SSO_ORIGINS`: your domain, or
`https://<project>.vercel.app`. The deployment URL `vercel deploy` prints first,
`https://<project>-<hash>-<team>.vercel.app`, changes with every deployment. Restart Barkpark
after the change, then run `bp instance check --env-file <file> --studio-url <origin>`.

## Brand

The sign-in page shows Barkpark Studio's mark and neutral colours unless the deployment
names its own (`app/src/lib/brand.ts`). All are build variables; a value of the wrong shape is ignored.

| Variable | What |
|---|---|
| `VITE_STUDIO_BRAND_LOGO`, `_LOGO_DARK` | Logo on the card, an `https://` URL or a path. With no dark logo the card stays light in dark mode |
| `VITE_STUDIO_BRAND_NAME` | The logo's alt text |
| `VITE_STUDIO_BRAND_INK`, `_INK_DARK`, `_PAPER`, `_PAPER_DARK` | Hex colours for the card's words and buttons, and its ground |
| `VITE_STUDIO_BRAND_FONT`, `_HEADING_FONT` | Font-family lists for the card and its title |
| `VITE_STUDIO_BRAND_FONT_CSS` | A stylesheet with the fonts' `@font-face` rules, hosted by whoever holds their licence. Never commit font files here |
| `VITE_STUDIO_SSO_PROVIDER` | The SSO button reads "Sign in with <provider>"; unset, "Sign in with your work account" |
| `VITE_STUDIO_SSO_LOGO` | `microsoft` draws Microsoft's sign-in button and four-square logo; or an `https://` URL or path to another provider's logo |
| `VITE_STUDIO_HIDE_CREDIT` | `1` drops "Made with Barkpark Studio" under the card. Unset, a studio with its own title shows it |

## Vercel

Deploy from the repository root with Root Directory `app`. The server imports
`scripts/lib/` and `fixtures/` from the root, so a deployment of `app/` alone fails.

| Setting | Value |
|---|---|
| Root Directory | `app`, with "Include files outside the root directory" on (the default) |
| Framework | TanStack Start (`app/vercel.json`) |
| Install / Build Command | `pnpm install --frozen-lockfile` / `pnpm build:vercel` (`app/vercel.json`) |
| Output Directory | framework default (do not set `dist`) |
| Node.js | 22.x. A new project starts on 24.x |

`app/vercel.json` cannot hold Root Directory or Node.js. Set both on the project:

```sh
vercel project add <project>
vercel link --project <project> --yes   # in the repository root
vercel api /v9/projects/<project> -X PATCH -f rootDirectory=app -f nodeVersion=22.x
```

Add each value from [Environment](#environment) with
`printf '%s' "<value>" | vercel env add <NAME> production`. Pipe the secrets so they never
reach the terminal:

```sh
openssl rand -base64 32 | tr -d '\n' | vercel env add STUDIO_SESSION_SECRET production --sensitive
bp instance studio-token --workspace <ws> -o json | jq -r .token \
  | vercel env add BARKPARK_TOKEN production --sensitive
vercel deploy --prod
```

`vercel env add` fails when the name already exists, and with `--sensitive` it shows only
"Saving…". Replace a value with `vercel env update <NAME> production` or remove it first
with `vercel env rm <NAME> production --yes`. Each `bp instance studio-token` run mints a
new token: keep the one Vercel holds and revoke the others with
`bp -w <ws> -p <project> token revoke <id> --yes`. `bp -w <ws> token ls` shows each
token's `last_used_at`, so the one the studio uses is the one with a recent read.

Any build on Vercel (`VERCEL=1`) uses the preset too. One Node 22 function
(`nodejs22.x`, streaming, 300 s) serves every page and API route; assets come from
Vercel's CDN, cached for a year. Vercel picks pnpm 10 for the lockfile; the build log's
pnpm and `engines` warnings are harmless.

A new project has Vercel Authentication on for deployment URLs only: each
`<project>-<hash>-<team>.vercel.app` asks for a Vercel login, while
`<project>.vercel.app` and your own domain stay open. To keep everyone but your people out,
protect all deployments in the project's Deployment Protection settings. Editors then sign
in twice, Vercel first, then Barkpark.

What differs from `serve`: a live stream (`/api/stream`) ends at 300 s and the tab
reopens it; a tab's pane change that reaches another instance gets 404 and the tab
reopens its stream there. No warm-up at boot, and no early preload of the editor chunk.

Check a build without deploying it:

```sh
pnpm --dir app install --frozen-lockfile
VITE_STUDIO_TITLE="My Studio" pnpm --dir app build:vercel
node scripts/verify-vercel-build.mjs   # loopback only: layout, function, /api/version, sign-in page
```

`vercel build` in a linked checkout gives the same output. `.vercel/` is never committed.
