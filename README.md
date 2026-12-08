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
**Monday 7 December.** 13 pull requests merged in Barkpark Studio. Classic previews and read-only bodies moved to the shared PortableDoc React renderer. Imported slugs keep their shape when cleared and retyped, links survive concurrent saves, and the Validation panel shows errors when every affected field is hidden. [The full day](docs/news/2026-12-07.md)
- **Reading and previews:** Presentation, version comparisons and read-only bodies use the shared renderer. Structure starts independent row preview reads alongside level-1 reference reads. ([#1731](https://github.com/FRIKKern/barkpark-studio/pull/1731), [#1236](https://github.com/FRIKKern/barkpark-studio/pull/1236), [#1497](https://github.com/FRIKKern/barkpark-studio/pull/1497))
- **Editing and validation:** Keep imported slugs and concurrent links intact, respect read-only annotation and canvas fields, and surface hidden-field errors. ([#1729](https://github.com/FRIKKern/barkpark-studio/pull/1729), [#1738](https://github.com/FRIKKern/barkpark-studio/pull/1738), [#1732](https://github.com/FRIKKern/barkpark-studio/pull/1732), [#1734](https://github.com/FRIKKern/barkpark-studio/pull/1734), [#1735](https://github.com/FRIKKern/barkpark-studio/pull/1735))
- **Fixture and test tools:** Keep production seeding read-only, consolidate rate-limit retries, and add an integer radio field to the fixture schema. ([#1736](https://github.com/FRIKKern/barkpark-studio/pull/1736), [#1730](https://github.com/FRIKKern/barkpark-studio/pull/1730), [#1348](https://github.com/FRIKKern/barkpark-studio/pull/1348))

**Sunday 6 December.** Two pull requests merged on Sunday, between 07:56 and 08:39 Oslo time: Saturday's News and one change to the shared browser test rig. On the desk target (Barkpark's Phoenix desk), a spec holding `**/_serverFn/**` now intercepts the desk's real reference-search GET (/v1/data/search/:dataset) instead of waiting in vain, letting J08's Searching... step run unchanged against the desk. [The full day](docs/news/2026-12-06.md)
- **Desk test rig:** on desk pages only, page.route translates a `**/_serverFn/**` hold to the desk's reference-search GET (excluding /suggestions), leaving studio pages and spec steps unchanged ([#1505](https://github.com/FRIKKern/barkpark-studio/pull/1505))
- **News:** the News for 5 December ([#1727](https://github.com/FRIKKern/barkpark-studio/pull/1727))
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
