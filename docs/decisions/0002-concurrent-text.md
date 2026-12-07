# 0002 — Keep revision-checked text merging; reject whole-value last-write-wins

Date: 2026-10-07 · Task: `task-fc12b12af287527a` · Scope: plain string fields.

Keep `ifRevisionID` + client three-way diff-match-patch merging; reject whole-value
last-write-wins (LWW). Local prototype timings do not justify a Yjs relay; prioritize live latency.

## Measured evidence

Two Chrome contexts typed four characters each at 40 ms/key, at opposite ends or the same point. [Raw trials](../../spikes/concurrent-text/results-2026-10-07.json).
Preservation requires convergence and all input characters; Studio also checks persistence. Both fields remained focused at the checkpoints in all 83 trials.

| Variant / shape | Both edits preserved | Last key → convergence p50 / p95 |
|---|---:|---:|
| LWW local control: ends / same point / offline | 0/10 each | No lossless convergence |
| Yjs local: opposite ends | 10/10 | 281 / 297 ms |
| Yjs local: same point | 10/10 | 281 / 283 ms |
| Yjs local: 650 ms offline | 10/10 | 778 / 810 ms, outage included |
| Current Studio: opposite ends | 10/10 persisted | 715 / 3104 ms |
| Current Studio: same point | 10/10 persisted | 4088 / 5637 ms |
| Current Studio: 10 s offline | 3/3 persisted | Reconnect → convergence 201–225 ms |

Local controls share 200 ms debounce + 100 ms simulated fanout, not live-backend latency predictions.
Studio uses Guerrilla, an isolated test dataset,
and repeated burst traffic. Preview logs recorded repeated HTTP 429 write retries;
per-trial attribution is unavailable. This matrix does not certify overlapping deletion, undo or IME.

## Consequences and server work

Prioritize [write/presence budgets](https://github.com/FRIKKern/barkpark/issues/21708) and [atomic draft creation](https://github.com/FRIKKern/barkpark/issues/21709); both already have BP tasks. Measure steady editing and conflict retries before J06 closes.
Yjs preserved concurrent inserts using [binary updates](https://docs.yjs.dev/api/document-updates) and [relative carets](https://docs.yjs.dev/api/relative-positions), but production adoption also needs scoped auth, durable update storage/compaction, reconnect state exchange, and a defined bridge to drafts, publish, history and undo.

Reproduce: `cd spikes/concurrent-text && pnpm install && pnpm measure` (local only). Real app: `node measure-studio.mjs`; set `STUDIO_URL`, Barkpark credentials and `BARKPARK_DATASET=e2e-local-*`. Output goes to `e2e/evidence/concurrent-text/` (`SPIKE_OUTPUT` to change); `node summarize.mjs` assembles the raw results.

## Rich-text blocks both editors changed (2026-11-19, `task-7777e1ba8c35d896`)

A paste, split or join saves the block (or the field) whole, not as span patches. Blocks both editors changed merge as text ([pt-merge.ts](../../app/src/lib/pt-merge.ts)): base blocks one side joined read as one text, with the new blocks a split made; both sides' changes go in letter by letter, each letter back to its span, and either save order stores the same text. The same text added at the same place by both is stored once; at two places, twice.
Every Portable Text merge leaves through one net ([pt-keep.ts](../../app/src/lib/pt-keep.ts)): each side's added text, read as a diff from the base, must be in the result; what is not goes at the end of the run of the block it was added to (never the end of the document). Typing, sent as span patches, too (`task-30946f2255a30d93`): when Barkpark's answer is not what was sent (the other editor split the block meanwhile), the field as it was just before the patch is read (trusted only if the patch applied to it gives the answer) and, where the answer puts a letter in another block, loses or doubles it, the typing is merged onto it whole (where in one block Barkpark put it stands); typing not yet sent merges whole under a frame that added or removed blocks ([pt-span.ts](../../app/src/lib/pt-span.ts)). A seeded fuzz (pt-fuzz.test.ts) holds all of this, both saves. Letters either side's diff takes out on one side of a block break and puts in again on the other, still in their own base block, are the base's with the break moved (a deletion of them holds: `task-39ac4770a54b587a`); anywhere else the merge cannot tell a moved letter from a new one, and the letter is kept (learning which letters each editor typed from their own operations: `task-07ae5617e9cb054f`). Known limit (`task-8ed857cec55bb8c5`): a paste whose text equals text the other deleted can still lose it, as before; pt-moved-letters.test.ts pins how often, a number that may only go down.
Invariant: a save fenced on revision R is built from R's value. The step that moves the fence (a frame, a refused save's read) merges each pending spot onto R and makes R its base (edit-bases.ts `rebase`); an edit takes its value, base and rev from one held document (edits.ts `write`).
