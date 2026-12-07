[![Barkpark Studio roadmap: phases 0 to 6 and after with journeys signed off by the quality owner, and those built awaiting sign-off, out of the total; side tracks counted apart](docs/images/roadmap.svg)](docs/ROADMAP.md)

## Vision

Editors should not notice they left Sanity. Barkpark Studio gives Barkpark the
editing feel people love in Sanity Studio: panes that open to the right without
end, references you can follow, pick, create and edit without losing your place,
typing that never waits on the network, and two people in one document, live.

We get there one journey at a time, each signed off side by side against a real
Sanity Studio in a real browser; tests stay few and fast. The journey list grows
whenever a scout finds an honest gap. Then plugins and a Presentation tool.

Past Sanity, the Freeform track: PortableDoc documents open in Barkpark's shared
canvas, the editor Barkdown hosts ([0004](docs/decisions/0004-portabledoc-freeform.md)).
Built with TanStack Start on Barkpark ([0001](docs/decisions/0001-stack-and-backend.md)).

## News

<!-- news:start -->
**Sunday 6 December.** Two pull requests merged on Sunday, between 07:56 and 08:39 Oslo time: Saturday's News and one change to the shared browser test rig. On the desk target (Barkpark's Phoenix desk), a spec holding `**/_serverFn/**` now intercepts the desk's real reference-search GET (/v1/data/search/:dataset) instead of waiting in vain, letting J08's Searching... step run unchanged against the desk. [The full day](docs/news/2026-12-06.md)
- **Desk test rig:** on desk pages only, page.route translates a `**/_serverFn/**` hold to the desk's reference-search GET (excluding /suggestions), leaving studio pages and spec steps unchanged ([#1505](https://github.com/FRIKKern/barkpark-studio/pull/1505))
- **News:** the News for 5 December ([#1727](https://github.com/FRIKKern/barkpark-studio/pull/1727))

**Saturday 5 December.** Forty-one pull requests merged, between 12:24 and 19:43 Oslo time. Rich text now refuses a javascript: or data: address in any link or url field, whether typed into a dialog or pasted; Vision's CSV export keeps a cell that starts with = as text; and a preview page can no longer open other panes through Presentation. Review changes can revert one array item and names the item that was edited, and Vision keeps a saved query's params and follows a query whose type comes from a param. 33 of the 41 say no test ran on the build Macs, so CI is their only proof. [The full day](docs/news/2026-12-05.md)
- **Safe links and inputs:** rich text dialogs and paste refuse a javascript: or data: address in href and in every url field, at any depth; Vision's CSV keeps formula-like cells as text; Presentation opens at previewUrl's path and checks a preview page's edit messages ([#1716](https://github.com/FRIKKern/barkpark-studio/pull/1716), [#1718](https://github.com/FRIKKern/barkpark-studio/pull/1718), [#1719](https://github.com/FRIKKern/barkpark-studio/pull/1719), [#1689](https://github.com/FRIKKern/barkpark-studio/pull/1689), [#1715](https://github.com/FRIKKern/barkpark-studio/pull/1715))
- **Locks and Review changes:** removing or duplicating a whole item passes, as in Sanity, while a locked value still may not change; a read-only fieldset locks its fields; Review changes reverts one array item, marks an edited item and ignores reordered keys; History folds edits only 5 minutes apart ([#1684](https://github.com/FRIKKern/barkpark-studio/pull/1684), [#1688](https://github.com/FRIKKern/barkpark-studio/pull/1688), [#1721](https://github.com/FRIKKern/barkpark-studio/pull/1721), [#1713](https://github.com/FRIKKern/barkpark-studio/pull/1713), [#1697](https://github.com/FRIKKern/barkpark-studio/pull/1697), [#1687](https://github.com/FRIKKern/barkpark-studio/pull/1687))
- **Vision, Presentation and fields:** a saved query keeps its params; Listen follows $type and survives a bad event; Presentation routes with a type alone or resolve(ctx) find their document; HH:mm:ss keeps seconds; a text field opens 10 lines high; the image picker obeys options.accept ([#1706](https://github.com/FRIKKern/barkpark-studio/pull/1706), [#1700](https://github.com/FRIKKern/barkpark-studio/pull/1700), [#1710](https://github.com/FRIKKern/barkpark-studio/pull/1710), [#1725](https://github.com/FRIKKern/barkpark-studio/pull/1725), [#1726](https://github.com/FRIKKern/barkpark-studio/pull/1726), [#1703](https://github.com/FRIKKern/barkpark-studio/pull/1703), [#1705](https://github.com/FRIKKern/barkpark-studio/pull/1705), [#1720](https://github.com/FRIKKern/barkpark-studio/pull/1720))
<!-- news:end -->

## Where things live (one fact, one home)

| What | Where |
|---|---|
| Why + plan + doctrine | Paper [`barkpark-studio-parity-plan`](https://guerrilla.barkpark.cloud/papers/barkpark-studio-parity-plan) |
| Phases | [`docs/ROADMAP.md`](docs/ROADMAP.md) |
| The quality bar + test budget | [`QUALITY.md`](QUALITY.md) |
| The journeys (the spec) | [`JOURNEYS.md`](JOURNEYS.md) |
| How we work; extending it (types, desk, inputs, actions, build); deploying (own server, Vercel) | [`CONTRIBUTING.md`](CONTRIBUTING.md), [`docs/EXTENDING.md`](docs/EXTENDING.md), [`docs/DEPLOY.md`](docs/DEPLOY.md) |
| License (Apache-2.0); ported code + their licenses | [`LICENSE`](LICENSE); [`THIRD-PARTY.md`](THIRD-PARTY.md) |
| Decisions | [`docs/decisions/`](docs/decisions/), one page each |
| Status, who does what | Barkpark tasks under goal `task-130be6b834d485ae`, mirrored to [FRIKKern/barkpark#21665](https://github.com/FRIKKern/barkpark/issues/21665). Never in docs |
| Bugs, "feels off", server gaps | [New issue](https://github.com/FRIKKern/barkpark-studio/issues/new/choose) → lands on that board ([0003](docs/decisions/0003-tracking-and-hygiene.md)) |

## Layout

```
app/                 TanStack Start studio (ours); only app/src/server/ talks to Barkpark
reference/sanity/    real Sanity Studio, the bar (project ecu57yeh, dataset production)
reference/preview-site/  the site its Presentation tool shows (J58–J64; see its README)
fixtures/            seed data + Barkpark schema, same content on both sides
e2e/                 Playwright: few, fast specs for what can break silently
scripts/             seed Barkpark, roadmap picture, doc checks
spikes/concurrent-text/  reproducible two-browser concurrency comparison (decision 0002)
```

## Run it

```sh
cd reference/sanity && SANITY_STUDIO_DATASET=e2e-local pnpm dev # reference, :3333; use this env for e2e too
pnpm exec sanity dataset import ../../fixtures/seed.ndjson --dataset e2e-local # seed isolated reference; never reset production
cp .env.example .env                            # BARKPARK_TOKEN (+ SANITY_TOKEN to verify the reference)
BARKPARK_DATASET=e2e-local node --env-file=.env scripts/seed-barkpark.mjs # seed + verify an isolated dataset
node --env-file=.env scripts/seed-bulk.mjs      # optional J41: e2e-local datasets only; see script for overrides
node --env-file=.env scripts/groq-conformance.mjs # read-only: ~40 Sanity queries, Sanity vs Barkpark e2e-local, pass/fail (--diff)
node --env-file=.env scripts/client-conformance.mjs # read-only: @sanity/client + image-url calls, Sanity vs Barkpark (--detail)
cd app && pnpm install && pnpm dev              # ours, http://localhost:3000 (/structure, /health)
pnpm check                                      # typecheck + build; fails if client code imports src/server
cd ../e2e && pnpm install && pnpm test          # journeys on both studios; ours on :3100 against dataset e2e-local
STUDIO_DEV_LOGIN=1 pnpm --dir ../app dev        # sign in as a seated editor (dev only; app/src/server/auth.ts)
```

See [seed modes and production safeguards](docs/EXTENDING.md#seeding-fixtures).

`pnpm reference` records Sanity; `pnpm recording` records our built app against
`e2e-local` (requires Barkpark environment variables). Both reuse J01/J02/J08/J17/
J19/J21/J22/J23 with two-second holds after content is ready. Reports and WebM clips
live under `e2e/evidence/{reference,studio}/<run>/`. Install dependencies and `pnpm --dir e2e exec playwright install ffmpeg`. Reference auth uses `pnpm --dir reference/sanity exec sanity login` or `SANITY_TOKEN`; credentials stay in memory. Link reviewed clips to tasks; recording alone is not sign-off.
Locally with no lane token in `.e2e-lane-tokens.json`, studio and rig share one token: refs-follow.spec and refs-used-in.spec skip their live-edit timing budgets (values still checked; `sharedLocalToken`).
