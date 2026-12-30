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
**Tuesday 29 December.** Tuesday brought 16 merges, and 14 of them change something in Studio itself. A reply you send again after a lost answer is no longer posted twice, and moving a list item keeps what others wrote meanwhile. Remove row takes only the row you picked, and Enter in a search opens the result that is marked. Seven fixes also got tests in Google Chrome. All of it is on main. [The full day](docs/news/2026-12-29.md)
- **Working beside others:** Moving a list item or removing a table row no longer touches what somebody else changed meanwhile, and a refused deletion keeps the translations together. ([#1882](https://github.com/FRIKKern/barkpark-studio/pull/1882), [#1883](https://github.com/FRIKKern/barkpark-studio/pull/1883), [#1880](https://github.com/FRIKKern/barkpark-studio/pull/1880))
- **Send, save and unpublish:** A reply or a new collection is made once, a typed slug and a publish date stay, and Unpublish selected no longer crashes on drafts. ([#1884](https://github.com/FRIKKern/barkpark-studio/pull/1884), [#1881](https://github.com/FRIKKern/barkpark-studio/pull/1881), [#1886](https://github.com/FRIKKern/barkpark-studio/pull/1886), [#1887](https://github.com/FRIKKern/barkpark-studio/pull/1887), [#1888](https://github.com/FRIKKern/barkpark-studio/pull/1888))
- **Search and tests:** Links and lists wait for the search you just typed, Enter opens the marked result, and ten browser tests cover seven fixes. ([#1885](https://github.com/FRIKKern/barkpark-studio/pull/1885), [#1891](https://github.com/FRIKKern/barkpark-studio/pull/1891), [#1892](https://github.com/FRIKKern/barkpark-studio/pull/1892), [#1895](https://github.com/FRIKKern/barkpark-studio/pull/1895), [#1894](https://github.com/FRIKKern/barkpark-studio/pull/1894))

**Monday 28 December.** Monday brought 40 merges, and 38 of them change something in Studio itself. Words you typed stay when you press beside a field, open another file or meet a save that fails. Lists put a row back when you leave a move halfway, a picture you paste shows its upload, and Enter in the middle of a Japanese, Chinese or Korean word only accepts the word. All of it is on main. [The full day](docs/news/2026-12-28.md)
- **Your words stay:** Tags, media titles, task drafts, comments and half-typed dates are kept, or Studio tells you that they are not saved. ([#1841](https://github.com/FRIKKern/barkpark-studio/pull/1841), [#1844](https://github.com/FRIKKern/barkpark-studio/pull/1844), [#1848](https://github.com/FRIKKern/barkpark-studio/pull/1848), [#1869](https://github.com/FRIKKern/barkpark-studio/pull/1869), [#1875](https://github.com/FRIKKern/barkpark-studio/pull/1875), [#1876](https://github.com/FRIKKern/barkpark-studio/pull/1876))
- **Lists and pictures:** A half-made move goes back, Replace keeps the old reference until you pick another, and a pasted picture shows its progress and has Cancel. ([#1846](https://github.com/FRIKKern/barkpark-studio/pull/1846), [#1847](https://github.com/FRIKKern/barkpark-studio/pull/1847), [#1864](https://github.com/FRIKKern/barkpark-studio/pull/1864), [#1853](https://github.com/FRIKKern/barkpark-studio/pull/1853), [#1860](https://github.com/FRIKKern/barkpark-studio/pull/1860), [#1871](https://github.com/FRIKKern/barkpark-studio/pull/1871))
- **Keys, comments and search:** Enter accepts a word without sending or replacing anything, a half-written comment is not thrown away without a question, and a late answer in Vision no longer covers a newer one. ([#1856](https://github.com/FRIKKern/barkpark-studio/pull/1856), [#1857](https://github.com/FRIKKern/barkpark-studio/pull/1857), [#1858](https://github.com/FRIKKern/barkpark-studio/pull/1858), [#1854](https://github.com/FRIKKern/barkpark-studio/pull/1854), [#1840](https://github.com/FRIKKern/barkpark-studio/pull/1840))
<!-- news:end -->

## Barkpark family

[Barkpark](https://github.com/FRIKKern/barkpark) · [Barkpark Studio](https://github.com/FRIKKern/barkpark-studio) · [Agility Editor](https://github.com/FRIKKern/agility-editor) · [PortableDoc](https://github.com/FRIKKern/portable-doc) · [Fluid Editor](https://github.com/FRIKKern/fluid-editor) · [Barkever](https://github.com/FRIKKern/barkever) · [BarkBot](https://github.com/FRIKKern/barkbot) · [Barkdown](https://github.com/FRIKKern/barkdown) · [MinMacs](https://github.com/FRIKKern/minmacs) · [Supervision](https://github.com/FRIKKern/barkpark-supervision)

[Apache 2.0](LICENSE) · [Third-party credits](THIRD-PARTY.md) · Barkpark house art with knitted letters and one rose stitch.
