# 0004 — PortableDoc documents: the Freeform editor

**Status:** accepted · 2026-10-05

## Decision

- Studio and Barkdown share Barkpark’s `bp-paper-canvas` (`barkpark/api/assets/paper-editor`).
  This supersedes the rich-text choice in [0001](0001-stack-and-backend.md).
- `<PortableDocEditor>` loads Core’s bundle in the browser, reads with `perspective=drafts`,
  and echoes one batch at a time before `acknowledgeOps`. Only documents retry on `details.actual`.
- For papers, `&bpmlView=true` asks the scoped JSON document route for `x-bpml-view`,
  the BPML fingerprint of the exact projection in `result.blocks`. Visibility can change
  at the same rev. Send that proof as `bpmlView` with `ifRev` from `result.rev`.
  Without proof, only add or reorder intact blocks. On 412 keep the draft and ask (D20).
- **Where it appears, per document type:**
  - **Freeform-main:** types defined as PortableDoc open in the canvas by default.
  - **Freeform-alternative:** types with an Expectation (`layout`) open in the
    Classic form, with a Classic ⇄ Freeform toggle over the same block list.
  - **Field:** a `richText` field (J10, J11) is the same canvas, scoped to that field.
  - Everything else: Classic form only (the Sanity-parity path).
- **Where the mode comes from (FF3):** `app/src/lib/editor-mode.ts`, from the
  schema's `layout`: a region that is the type's own richText field means main,
  any other layout alternative, none none. A studio map (`EDITOR_MODES`: `paper`
  main) overrides it. The URL's `view` names only a non-default view, so a type
  opens in its own default.
- **The one invariant:** both views read one block list. A Classic edit changes
  only bound values (server `BoundFieldSync`), never free blocks or order.
  Switching views is lossless both ways.

## Focus rule

Side track: at most one PR in five, never interrupts a Sanity journey, counted
apart (D-journeys) so the Sanity 1:1 number stays honest.

## Known limit (D11)

Carets are shared over presence (Barkpark #22510, #22512); text is not merged
live. Remote saves apply when idle, after any pending local edit. See D05 and
D20 in [JOURNEYS.md](../../JOURNEYS.md) for conflicts.
