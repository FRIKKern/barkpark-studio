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
**Sunday 20 December.** When someone else changes a paper while you write, Studio now stops saving at once, shows the conflict card and keeps every refused draft on offer until you discard it or put the words back. A heading or paragraph next to an image can now be edited instead of being refused with 412, and each kept draft shows its text in a read-only box you can select and copy. Both changes merged ahead of Barkpark’s new write wall, which refuses a change to an existing block unless the save proves which text the editor read; 148 of 148 Vitest and 81 of 81 focused Node tests passed for the image fix. Saturday’s recap reached the README. [The full day](docs/news/2026-12-20.md)
- **Paper conflicts:** A refused paper save stops automatic saving, and each refused draft stays on offer on its own until you discard it or put the words back. ([#1822](https://github.com/FRIKKern/barkpark-studio/pull/1822))
- **Papers with images:** Text beside an image saves again, edits stay on the draft, and kept words can be selected and copied from a read-only box. ([#1824](https://github.com/FRIKKern/barkpark-studio/pull/1824))
- **News:** Open the recap for 19 December from the project front page. ([#1823](https://github.com/FRIKKern/barkpark-studio/pull/1823))

**Saturday 19 December.** Editing a stored comment, or moving its anchor in the text, now saves a draft instead of publishing it, and only a publisher’s explicit Review and publish comment makes it public. Before, a publisher’s text change could publish a viewer’s edited comment under the publisher’s name with no review; an unconfirmed stored comment publish is now refused with 428, and 101 Node and 134 Vitest tests passed. The scheduled pack sync no longer turns main red when GitHub refuses to let Actions open its pull request, with 1,814 of 1,814 Node tests passing. Friday’s recap reached the README. [The full day](docs/news/2026-12-19.md)
- **Comment approval:** Comment edits, status, reactions and moved anchors stay drafts until a publisher reviews the diff and presses Publish this version. ([#1820](https://github.com/FRIKKern/barkpark-studio/pull/1820))
- **Pack sync:** When Actions may not open the sync pull request, the run ends green with a notice once the pushed branch is confirmed. ([#1819](https://github.com/FRIKKern/barkpark-studio/pull/1819))
- **News:** Open the recap for 18 December from the project front page. ([#1817](https://github.com/FRIKKern/barkpark-studio/pull/1817))
<!-- news:end -->

## Barkpark family

[Barkpark](https://github.com/FRIKKern/barkpark) · [Barkpark Studio](https://github.com/FRIKKern/barkpark-studio) · [Agility Editor](https://github.com/FRIKKern/agility-editor) · [PortableDoc](https://github.com/FRIKKern/portable-doc) · [Fluid Editor](https://github.com/FRIKKern/fluid-editor) · [Barkever](https://github.com/FRIKKern/barkever) · [BarkBot](https://github.com/FRIKKern/barkbot) · [Barkdown](https://github.com/FRIKKern/barkdown) · [MinMacs](https://github.com/FRIKKern/minmacs) · [Supervision](https://github.com/FRIKKern/barkpark-supervision)

[Apache 2.0](LICENSE) · [Third-party credits](THIRD-PARTY.md) · Barkpark house art with knitted letters and one rose stitch.
