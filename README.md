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
**Wednesday 2 December.** Sixty-three pull requests merged, and nothing went straight to main. In the evening 20 of them brought Sanity's behaviour to the editor: lists of numbers, URLs and emails can be edited, a field the schema lacks shows the Unknown fields card with Remove, a file opens in a new tab, and a translated type can be created per language and duplicated with all its translations. The morning's 28 Studio fixes stop one broken live frame from cutting every tab's stream, catch duplicate array objects whatever their key order, and make five more places read Norwegian. 14 PRs say no test ran before CI, and 29 were not checked side by side against Sanity, as the build Macs have no browsers. [The full day](docs/news/2026-12-02.md)
- **Editing, as in Sanity:** lists of numbers, URLs and emails get rows; unknown fields can be seen and removed; a file opens in a new tab and shows its own fields; Create new per language and Duplicate with translations; list titles read a path or a reference ([#1578](https://github.com/FRIKKern/barkpark-studio/pull/1578), [#1556](https://github.com/FRIKKern/barkpark-studio/pull/1556), [#1562](https://github.com/FRIKKern/barkpark-studio/pull/1562), [#1563](https://github.com/FRIKKern/barkpark-studio/pull/1563), [#1569](https://github.com/FRIKKern/barkpark-studio/pull/1569), [#1576](https://github.com/FRIKKern/barkpark-studio/pull/1576), [#1567](https://github.com/FRIKKern/barkpark-studio/pull/1567))
- **Tasks, plugins and Presentation:** the Tasks list reads past 500 and flags overdue tasks; @ in a task names people who then follow it; a crashing plugin tool keeps the navbar; at phone width a click on the preview opens the document ([#1547](https://github.com/FRIKKern/barkpark-studio/pull/1547), [#1564](https://github.com/FRIKKern/barkpark-studio/pull/1564), [#1574](https://github.com/FRIKKern/barkpark-studio/pull/1574), [#1559](https://github.com/FRIKKern/barkpark-studio/pull/1559), [#1560](https://github.com/FRIKKern/barkpark-studio/pull/1560), [#1565](https://github.com/FRIKKern/barkpark-studio/pull/1565))
- **Fixes and plain words:** one bad live frame no longer cuts every tab's stream; Unique ignores key order; a 12-hour time refuses hour 13; refused writes and broken intent links say why; Diagnostics reads Norwegian ([#1510](https://github.com/FRIKKern/barkpark-studio/pull/1510), [#1502](https://github.com/FRIKKern/barkpark-studio/pull/1502), [#1522](https://github.com/FRIKKern/barkpark-studio/pull/1522), [#1515](https://github.com/FRIKKern/barkpark-studio/pull/1515), [#1550](https://github.com/FRIKKern/barkpark-studio/pull/1550), [#1529](https://github.com/FRIKKern/barkpark-studio/pull/1529))

**Tuesday 1 December.** Eighty pull requests merged, nearly all small fixes, and nothing went straight to main. A split pane's own History, Validation and Comments open again, Search's Contains image and Contains file filters list the dataset's assets again, and a list with more than 200 drafts marks each draft's published version. Seven error messages that showed raw server text now say plainly what failed, and six places that showed English in a Norwegian workspace now read Norwegian. The end-to-end tests' time plan was re-recorded from main's last 10 runs, and a new record of each step's time shows page loads take 85.6 of the tests' 331 seconds. [The full day](docs/news/2026-12-01.md)
- **Things that did nothing work again:** a split pane's History, Validation and Comments open; the image and file search filters list assets; past 200 drafts each one's published version is read; the Preview view loads from the preview site ([#1444](https://github.com/FRIKKern/barkpark-studio/pull/1444), [#1442](https://github.com/FRIKKern/barkpark-studio/pull/1442), [#1461](https://github.com/FRIKKern/barkpark-studio/pull/1461), [#1484](https://github.com/FRIKKern/barkpark-studio/pull/1484))
- **Plain words:** History, Stats, Releases and restore errors say what failed, with Retry where it helps; the Stats tool, the paused toast and the user menu read Norwegian in nb-NO ([#1482](https://github.com/FRIKKern/barkpark-studio/pull/1482), [#1466](https://github.com/FRIKKern/barkpark-studio/pull/1466), [#1469](https://github.com/FRIKKern/barkpark-studio/pull/1469), [#1479](https://github.com/FRIKKern/barkpark-studio/pull/1479), [#1449](https://github.com/FRIKKern/barkpark-studio/pull/1449), [#1431](https://github.com/FRIKKern/barkpark-studio/pull/1431), [#1480](https://github.com/FRIKKern/barkpark-studio/pull/1480))
- **Under the hood:** reads of a hanging Barkpark give up; bad requests answer 400, not 500; a tab rejoins with its own presence after a deploy; the test plan re-recorded and its steps timed ([#1418](https://github.com/FRIKKern/barkpark-studio/pull/1418), [#1470](https://github.com/FRIKKern/barkpark-studio/pull/1470), [#1404](https://github.com/FRIKKern/barkpark-studio/pull/1404), [#1441](https://github.com/FRIKKern/barkpark-studio/pull/1441), [#1452](https://github.com/FRIKKern/barkpark-studio/pull/1452), [#1437](https://github.com/FRIKKern/barkpark-studio/pull/1437), [#1438](https://github.com/FRIKKern/barkpark-studio/pull/1438))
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
node --env-file=.env scripts/seed-barkpark.mjs  # seed + verify BARKPARK_DATASET (your e2e-<you>; production refused)
node --env-file=.env scripts/seed-bulk.mjs      # optional J41: e2e-local datasets only; see script for overrides
node --env-file=.env scripts/groq-conformance.mjs # read-only: ~40 Sanity queries, Sanity vs Barkpark e2e-local, pass/fail (--diff)
node --env-file=.env scripts/client-conformance.mjs # read-only: @sanity/client + image-url calls, Sanity vs Barkpark (--detail)
cd app && pnpm install && pnpm dev              # ours, http://localhost:3000 (/structure, /health)
pnpm check                                      # typecheck + build; fails if client code imports src/server
cd ../e2e && pnpm install && pnpm test          # journeys on both studios; ours on :3100 against dataset e2e-local
STUDIO_DEV_LOGIN=1 pnpm --dir ../app dev        # sign in as a seated editor (dev only; app/src/server/auth.ts)
```

`pnpm reference` records Sanity; `pnpm recording` records our built app against
`e2e-local` (requires Barkpark environment variables). Both reuse J01/J02/J08/J17/
J19/J21/J22/J23 with two-second holds after content is ready. Reports and WebM clips
live under `e2e/evidence/{reference,studio}/<run>/`. Install dependencies and `pnpm --dir e2e exec playwright install ffmpeg`. Reference auth uses `pnpm --dir reference/sanity exec sanity login` or `SANITY_TOKEN`; credentials stay in memory. Link reviewed clips to tasks; recording alone is not sign-off.
Locally with no lane token in `.e2e-lane-tokens.json`, studio and rig share one token: refs-follow.spec and refs-used-in.spec skip their live-edit timing budgets (values still checked; `sharedLocalToken`).
