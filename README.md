<h1 align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/wordmark-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/wordmark-light.svg">
  <img src="docs/brand/wordmark-light.svg" width="710" alt="Barkpark Studio">
</picture></h1>

**Barkpark Studio is an open-source editor for teams that write and publish on [Barkpark](https://github.com/FRIKKern/barkpark).**
Define the fields for articles and authors, then edit together and see how a draft looks on your site.

<p align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/milestones-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/milestones-light.svg">
  <img src="docs/brand/milestones-light.svg" width="830" alt="Five areas have passed side-by-side checks, including live editing and history. Panes and references are in review, with forms next.">
</picture></p>

## Three things matter most

1. **[Keep your place](e2e/journeys/panes.spec.ts).** Follow an article’s author into the next pane and keep the draft open.
2. **[Write together](e2e/journeys/live-edit.spec.ts).** Two people can type in the same field without losing either person’s edits.
3. **[Check the page as you type](e2e/journeys/visual-editing.spec.ts).** Compare the draft with the published page, then click a heading to edit it.

<p align="center"><a href="docs/images/hero.svg"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/hero-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/brand/hero-light.svg">
  <img src="docs/images/brand/hero-light.svg" width="830" alt="An editor updates Ferry to Senja, adds a line and tags the Summer issue. The preview follows each edit. All three fields pass validation and revision 15 goes live.">
</picture></a></p>

*An illustrated edit of a sample article.* [Watch two editors work in Studio](https://raw.githubusercontent.com/FRIKKern/barkpark/main/docs/readme/studio-live-dark.webp) · [Recording run](https://github.com/FRIKKern/barkpark-studio/actions/runs/46763350031)

## Run it

Use Node.js 22 and pnpm 9.12.0. Copy [`.env.example`](.env.example) to `.env` in the repository root and set your [Barkpark connection](docs/DEPLOY.md#environment). Development sessions share `BARKPARK_TOKEN`, so use a workspace and dataset where you can safely edit.

```sh
cd app
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:3000](http://localhost:3000). For a fresh dataset, see [how to load sample content](docs/EXTENDING.md#seeding-fixtures).

## Where we are

| Area | What works today | What to check |
| --- | --- | --- |
| Panes and forms | Follow references, edit drafts and publish. [Field errors block publishing](app/src/lib/publish-check.ts). | Some [editing journeys](JOURNEYS.md) still need side-by-side sign-off. |
| Live editing and history | See collaborators’ changes and [restore a revision](e2e/journeys/history.spec.ts). | [Concurrent typing](docs/decisions/0002-concurrent-text.md) depends on the [Barkpark server version](docs/DEPLOY.md#environment). |
| PortableDoc | [Switch between fields and the Freeform canvas](e2e/journeys/freeform-classic.spec.ts) on one draft. | The [document type](docs/decisions/0004-portabledoc-freeform.md) must enable both views. |
| Presentation | Preview the draft and click a field on the page to edit it. | [Your site needs a preview connection](docs/EXTENDING.md). |

## How we build it

[TanStack Start](docs/decisions/0001-stack-and-backend.md) runs the editor. Barkpark stores the schemas, documents and history. We run the same tasks in Studio and Sanity Studio with matching sample data and compare them against [our quality bar](QUALITY.md).

[Roadmap](docs/ROADMAP.md) · [Task board](https://github.com/FRIKKern/barkpark/issues/21665) · [Decisions](docs/decisions/) · [Contribute](CONTRIBUTING.md) · [Extend](docs/EXTENDING.md) · [Deploy](docs/DEPLOY.md) · [Report an issue](https://github.com/FRIKKern/barkpark-studio/issues/new/choose)

## News

<!-- news:start -->
**Thursday 17 December.** Three fixes reached the studio on Thursday. A custom role that Barkpark lets administer a workspace can now manage its members, kept edits wait while a restored document is still scheduled, and a document that no longer fits a list’s filter leaves that list. Each fix came with a test that failed on main first, and the last run passed 1,582 library tests. Wednesday’s recap reached the README. [The full day](docs/news/2026-12-17.md)
- **Members:** A custom role with Barkpark’s admin verdict manages the roster like a built-in admin seat. ([#1812](https://github.com/FRIKKern/barkpark-studio/pull/1812))
- **Restore and lists:** A restored, still scheduled document holds its kept edits until Pause to edit, and a moved tree child leaves its old level. ([#1813](https://github.com/FRIKKern/barkpark-studio/pull/1813), [#1814](https://github.com/FRIKKern/barkpark-studio/pull/1814))
- **News:** Open the recap for 16 December from the project front page. ([#1811](https://github.com/FRIKKern/barkpark-studio/pull/1811))

**Wednesday 16 December.** A customer deployment can now build the studio with its own config, and nothing of the demo config reaches that build. Editors got fixes for images, dates and links: an image’s alt text is checked as they type, a new array item fills $today in the workspace’s time zone, and a url field can allow mailto, tel or a relative address. Eleven of the 26 merges tightened the test rig, the CI timing plan and the pack sync job. [The full day](docs/news/2026-12-16.md)
- **Deploys, access and live updates:** A customer build takes its own config, scheduled drafts say why a write is refused, and Request access waits a minute for a new seat. ([#1785](https://github.com/FRIKKern/barkpark-studio/pull/1785), [#1808](https://github.com/FRIKKern/barkpark-studio/pull/1808), [#1803](https://github.com/FRIKKern/barkpark-studio/pull/1803), [#1794](https://github.com/FRIKKern/barkpark-studio/pull/1794), [#1792](https://github.com/FRIKKern/barkpark-studio/pull/1792), [#1790](https://github.com/FRIKKern/barkpark-studio/pull/1790))
- **Fields and validation:** Images keep their member type and check their own fields, $today follows the workspace zone, and a url field can name its schemes. ([#1788](https://github.com/FRIKKern/barkpark-studio/pull/1788), [#1787](https://github.com/FRIKKern/barkpark-studio/pull/1787), [#1789](https://github.com/FRIKKern/barkpark-studio/pull/1789), [#1798](https://github.com/FRIKKern/barkpark-studio/pull/1798), [#1804](https://github.com/FRIKKern/barkpark-studio/pull/1804), [#1791](https://github.com/FRIKKern/barkpark-studio/pull/1791), [#1809](https://github.com/FRIKKern/barkpark-studio/pull/1809), [#1810](https://github.com/FRIKKern/barkpark-studio/pull/1810))
- **Test rig and timing:** Shard timings book each cold start apart, rig reads find a document of any type, and two desk reports keep their columns. ([#1797](https://github.com/FRIKKern/barkpark-studio/pull/1797), [#1802](https://github.com/FRIKKern/barkpark-studio/pull/1802), [#1793](https://github.com/FRIKKern/barkpark-studio/pull/1793), [#1806](https://github.com/FRIKKern/barkpark-studio/pull/1806), [#1796](https://github.com/FRIKKern/barkpark-studio/pull/1796), [#1795](https://github.com/FRIKKern/barkpark-studio/pull/1795), [#1800](https://github.com/FRIKKern/barkpark-studio/pull/1800), [#1801](https://github.com/FRIKKern/barkpark-studio/pull/1801), [#1805](https://github.com/FRIKKern/barkpark-studio/pull/1805), [#1807](https://github.com/FRIKKern/barkpark-studio/pull/1807), [#1799](https://github.com/FRIKKern/barkpark-studio/pull/1799))
<!-- news:end -->

## Barkpark family

[Barkpark](https://github.com/FRIKKern/barkpark) · [Barkpark Studio](https://github.com/FRIKKern/barkpark-studio) · [Agility Editor](https://github.com/FRIKKern/agility-editor) · [PortableDoc](https://github.com/FRIKKern/portable-doc) · [Fluid Editor](https://github.com/FRIKKern/fluid-editor) · [Barkever](https://github.com/FRIKKern/barkever) · [BarkBot](https://github.com/FRIKKern/barkbot) · [Barkdown](https://github.com/FRIKKern/barkdown) · [MinMacs](https://github.com/FRIKKern/minmacs) · [Supervision](https://github.com/FRIKKern/barkpark-supervision)

[Apache 2.0](LICENSE) · [Third-party credits](THIRD-PARTY.md) · Barkpark house art with knitted letters and one rose stitch.
