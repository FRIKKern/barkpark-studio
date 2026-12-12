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
**Friday 11 December.** Three pull requests merged in Barkpark Studio, none in the app. Every script that starts a browser or Playwright now stops at once on a machine marked no-browser and says where to run instead. The README gained Thursday’s recap. [The full day](docs/news/2026-12-11.md)
- **No browser on the owner’s machine:** Browser tests, screenshots and the local CI fallback refuse to start on a machine marked no-browser, checking a machine-wide marker first. ([#1777](https://github.com/FRIKKern/barkpark-studio/pull/1777), [#1779](https://github.com/FRIKKern/barkpark-studio/pull/1779))
- **Documentation:** Read Thursday’s recap from the README. ([#1778](https://github.com/FRIKKern/barkpark-studio/pull/1778))

**Thursday 10 December.** Four pull requests merged in Barkpark Studio. Version history for Barkifacts now reads pages saved in Barkpark’s new file layout, and Restore stays off where an older picture or file cannot be read back safely. The browser tests seed content that Barkpark can publish, and roadmap housekeeping runs once a day. [The full day](docs/news/2026-12-10.md)
- **Barkifact history:** Open and restore saved HTML from the new file layout, with Restore kept off where an older asset is gone. ([#1774](https://github.com/FRIKKern/barkpark-studio/pull/1774))
- **Tests and housekeeping:** Seed publishable test content for the browser journeys and refresh the roadmap once a day. ([#1775](https://github.com/FRIKKern/barkpark-studio/pull/1775), [#1772](https://github.com/FRIKKern/barkpark-studio/pull/1772))
- **Documentation:** Read Wednesday’s recap from the README. ([#1776](https://github.com/FRIKKern/barkpark-studio/pull/1776))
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
