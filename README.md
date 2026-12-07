<h1><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/wordmark-dark.svg">
    <img src="docs/brand/wordmark-light.svg" width="760" alt="Barkpark Studio">
</picture></h1>
<p><sub>a <a href="https://github.com/FRIKKern/barkpark">Barkpark</a> project</sub></p>

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/park-scene-dark.svg"><img src="docs/brand/park-scene-light.svg" width="760" alt="Athens Acropolis Cultural World Park with a Greek meander-key border"></picture></p>

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/milestones-dark.svg"><img src="docs/brand/milestones-light.svg" width="760" alt="Studio milestones, from the foundation through live editing, history, and Presentation. Panes and references are in motion."></picture>

**Barkpark Studio is an open-source workspace for editing and publishing content on Barkpark. Follow a reference without leaving your draft, and see your teammate’s edits as you type.**

## Three things matter most

1. **[Keep your place](#editing-panes).** Open a referenced document alongside the one you’re editing.
2. **[Edit together](#live-editing).** See who’s editing each field and watch their changes arrive.
3. **[Work on a canvas](#freeform).** Open PortableDoc documents in Barkpark’s shared Freeform editor.

## Live editing

<a href="https://raw.githubusercontent.com/FRIKKern/barkpark/main/docs/readme/studio-live-dark.png">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/FRIKKern/barkpark/main/docs/readme/studio-live-dark.png">
    <img src="https://raw.githubusercontent.com/FRIKKern/barkpark/main/docs/readme/studio-live-dark.webp" width="760" alt="Two editors updating the same post in Barkpark Studio. One edits the title while the other types in the excerpt.">
  </picture>
</a>

Two editors, one post, recorded with sample content. [Capture run](https://github.com/FRIKKern/barkpark-studio/actions/runs/46763350031)

## Quick start

Use Node.js 22 and pnpm 9.12.0. Copy [`.env.example`](.env.example) to `.env` and fill in your [Barkpark connection](docs/DEPLOY.md#environment).

```sh
pnpm --dir app install --frozen-lockfile
pnpm --dir app dev
```

Open `http://localhost:3000`. For sample content, see [seeding fixtures](docs/EXTENDING.md#seeding-fixtures).

## What works today

### Editing panes

Follow, pick, create, and edit references in panes that open to the right. Forms support drafts, validation, and publishing. We check each editing journey side by side with Sanity Studio. Panes and forms still have journeys to sign off. [Roadmap](docs/ROADMAP.md) · [Sign-off counts](docs/images/roadmap.svg)

### Freeform

PortableDoc types can open in the shared canvas. Configured types can switch between Classic fields and Freeform on the same draft. [Freeform design](docs/decisions/0004-portabledoc-freeform.md)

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

## Project guide

| What | Where |
|---|---|
| Editing journeys and quality bar | [Journeys](JOURNEYS.md) · [Quality](QUALITY.md) |
| Contribute, extend, or deploy | [Contributing](CONTRIBUTING.md) · [Extending](docs/EXTENDING.md) · [Deploying](docs/DEPLOY.md) |
| Plan and decisions | [Plan](https://guerrilla.barkpark.cloud/papers/barkpark-studio-parity-plan) · [Decisions](docs/decisions/) |
| Work and feedback | [Task board](https://github.com/FRIKKern/barkpark/issues/21665) · [Report an issue](https://github.com/FRIKKern/barkpark-studio/issues/new/choose) |

## Barkpark family

[Barkpark](https://github.com/FRIKKern/barkpark) · [Barkpark Studio](https://github.com/FRIKKern/barkpark-studio) · [Agility Editor](https://github.com/FRIKKern/agility-editor) · [PortableDoc](https://github.com/FRIKKern/portable-doc) · [Fluid Editor](https://github.com/FRIKKern/fluid-editor) · [Barkever](https://github.com/FRIKKern/barkever) · [Barkbot](https://github.com/FRIKKern/barkbot) · [Barkdown](https://github.com/FRIKKern/barkdown) · [MinMacs](https://github.com/FRIKKern/minmacs) · [Supervision](https://github.com/FRIKKern/barkpark-supervision)

<p><img src="docs/brand/mark.svg" width="48" height="48" alt="Three fields stitch their text into a page."></p>

[Apache 2.0](LICENSE) · [Third-party credits](THIRD-PARTY.md) · Barkpark house art, knitted letters and one rose stitch.
