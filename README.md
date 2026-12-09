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
**Tuesday 8 December.** 32 pull requests merged in Barkpark Studio. Validation jumps open the right rich-text block, and the visual editor keeps unsaved words when a field disappears. Deployments can brand sign-in. A dataset-bound Studio token or an explicit allowlist limits the workspace menu. [The full day](docs/news/2026-12-08.md)
- **Editing:** Keep the caret with a remote paste, preserve concurrent edits on undo, and switch to Classic with the active field intact. ([#1760](https://github.com/FRIKKern/barkpark-studio/pull/1760), [#1761](https://github.com/FRIKKern/barkpark-studio/pull/1761), [#1744](https://github.com/FRIKKern/barkpark-studio/pull/1744), [#1762](https://github.com/FRIKKern/barkpark-studio/pull/1762), [#1737](https://github.com/FRIKKern/barkpark-studio/pull/1737), [#1748](https://github.com/FRIKKern/barkpark-studio/pull/1748), [#1741](https://github.com/FRIKKern/barkpark-studio/pull/1741), [#1758](https://github.com/FRIKKern/barkpark-studio/pull/1758), [#1750](https://github.com/FRIKKern/barkpark-studio/pull/1750), [#1755](https://github.com/FRIKKern/barkpark-studio/pull/1755), [#1743](https://github.com/FRIKKern/barkpark-studio/pull/1743), [#1747](https://github.com/FRIKKern/barkpark-studio/pull/1747), [#1751](https://github.com/FRIKKern/barkpark-studio/pull/1751), [#1753](https://github.com/FRIKKern/barkpark-studio/pull/1753), [#1763](https://github.com/FRIKKern/barkpark-studio/pull/1763))
- **Validation:** Open the matching block from a validation result, validate mixed reference arrays, and keep drafts unpublished when the slug check fails. ([#1740](https://github.com/FRIKKern/barkpark-studio/pull/1740), [#1745](https://github.com/FRIKKern/barkpark-studio/pull/1745), [#1752](https://github.com/FRIKKern/barkpark-studio/pull/1752), [#1746](https://github.com/FRIKKern/barkpark-studio/pull/1746), [#1754](https://github.com/FRIKKern/barkpark-studio/pull/1754), [#1739](https://github.com/FRIKKern/barkpark-studio/pull/1739), [#1756](https://github.com/FRIKKern/barkpark-studio/pull/1756), [#1759](https://github.com/FRIKKern/barkpark-studio/pull/1759))
- **Sign-in and workspace access:** Brand the sign-in card, limit the workspace menu, and find new artwork and a live-edit recording in the README. ([#1767](https://github.com/FRIKKern/barkpark-studio/pull/1767), [#1768](https://github.com/FRIKKern/barkpark-studio/pull/1768), [#1769](https://github.com/FRIKKern/barkpark-studio/pull/1769), [#1770](https://github.com/FRIKKern/barkpark-studio/pull/1770), [#1765](https://github.com/FRIKKern/barkpark-studio/pull/1765), [#1766](https://github.com/FRIKKern/barkpark-studio/pull/1766), [#1742](https://github.com/FRIKKern/barkpark-studio/pull/1742), [#1749](https://github.com/FRIKKern/barkpark-studio/pull/1749), [#1764](https://github.com/FRIKKern/barkpark-studio/pull/1764))

**Monday 7 December.** 13 pull requests merged in Barkpark Studio. Classic previews and read-only bodies moved to the shared PortableDoc React renderer. Imported slugs keep their shape when cleared and retyped, links survive concurrent saves, and the Validation panel shows errors when every affected field is hidden. [The full day](docs/news/2026-12-07.md)
- **Reading and previews:** Presentation, version comparisons and read-only bodies use the shared renderer. Structure starts independent row preview reads alongside level-1 reference reads. ([#1731](https://github.com/FRIKKern/barkpark-studio/pull/1731), [#1236](https://github.com/FRIKKern/barkpark-studio/pull/1236), [#1497](https://github.com/FRIKKern/barkpark-studio/pull/1497))
- **Editing and validation:** Keep imported slugs and concurrent links intact, respect read-only annotation and canvas fields, and surface hidden-field errors. ([#1729](https://github.com/FRIKKern/barkpark-studio/pull/1729), [#1738](https://github.com/FRIKKern/barkpark-studio/pull/1738), [#1732](https://github.com/FRIKKern/barkpark-studio/pull/1732), [#1734](https://github.com/FRIKKern/barkpark-studio/pull/1734), [#1735](https://github.com/FRIKKern/barkpark-studio/pull/1735))
- **Fixture and test tools:** Keep production seeding read-only, consolidate rate-limit retries, and add an integer radio field to the fixture schema. ([#1736](https://github.com/FRIKKern/barkpark-studio/pull/1736), [#1730](https://github.com/FRIKKern/barkpark-studio/pull/1730), [#1348](https://github.com/FRIKKern/barkpark-studio/pull/1348))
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
