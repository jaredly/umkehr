# Implementation Log

Last updated: 2026-07-15.

## Phase 1: Document View

- Added `BlockDocumentViewInput`, `BlockDocumentView`, and `buildBlockDocumentView` in
  `packages/block-editor/src/editorView.ts`.
- Added explicit readonly state/registry provenance and exact whole-view reuse for identical
  sources.
- Reused the existing formatted block, annotation, topology, render-tree, character-id, and list
  number identity logic for changed states.
- Kept the combined builder temporarily as a compile-safe checkpoint; it will be removed in
  Phase 2 as planned.
- Verification: `pnpm --filter @umkehr/block-editor typecheck` passed.

Issues/workarounds: none.

## Phase 2: Overlay View

- Added `EditorOverlayViewInput`, `EditorOverlayView`, and `buildEditorOverlayView`.
- Moved selection resolution, drag selection, popover selection, active mark, and per-block
  decoration derivation onto the authoritative `BlockDocumentView`.
- Preserved structural identity reuse for selections, marks, popover ids, and decoration map
  entries.
- Added whole-overlay reuse when its document view and all derived outputs are unchanged.
- Removed `BlockEditorView`, `BlockEditorViewInput`, `buildBlockEditorView`, and the hidden
  `viewSources` provenance cache from `editorView.ts`.

Issues/workarounds: the package is intentionally between API extraction and caller integration at
this checkpoint, so full package typecheck is deferred to Phase 3.

## Phase 3: Editor Integration

- Replaced the combined editor view memo in `BlockRichTextEditor` with independent document and
  overlay memos and previous-view refs.
- Limited document memo dependencies to `replica.state` and `registry`; selection and local UI
  inputs now affect only the overlay memo.
- Split document and overlay destructuring without changing downstream render contexts,
  callbacks, effects, or controlled props.
- Confirmed no combined builder/type references remain in package or example source.
- Verification: `pnpm --filter @umkehr/block-editor typecheck` passed.

Issues/workarounds: none.

## Phase 4: Identity Tests

- Added `packages/block-editor/src/editorView.test.ts` with five focused tests covering:
  selection-only document reuse, equivalent whole-overlay reuse, text-edit block/topology reuse,
  annotation-body isolation, and structural topology invalidation.
- Added both positive and negative `toBe` identity assertions so stale reuse and unnecessary
  replacement are independently detected.
- Targeted verification: 5 tests passed.

Issue: the initial fixture used actor/session ids containing hyphens, which block CRDT ids reject.
Workaround: changed the deterministic ids to `viewtest` and `viewdoc`; the tests then passed.

## Phase 5: Verification and Cleanup

- Confirmed no stale `BlockEditorView`, `buildBlockEditorView`, or `viewSources` symbols remain.
- `pnpm --filter @umkehr/block-editor build` passed.
- `pnpm --filter @umkehr/block-editor test` passed: 100 tests.
- `pnpm --filter @umkehr/block-editor typecheck` passed.
- Focused example app verification passed: 261 tests, with 1 existing skip.
- `pnpm --filter @umkehr/example-block-rich-text build` passed.
- `pnpm run typecheck:examples` passed.
- `git diff --check` passed.
- Started the example successfully at `http://127.0.0.1:5176/` and verified its HTML entry over
  HTTP.

Issues/workarounds:

- An extra `--` in the initial dev-server command was forwarded to Vite, which ignored the
  requested host/port. Retried with `pnpm ... dev --host ... --port ...`.
- The sandbox denied the local listener with `EPERM`; reran the correctly shaped command with
  approved localhost binding.
- Browser automation is not exposed in this session, so interactive smoke coverage comes from
  the 261-test app suite plus the live-server HTTP check.
- Vite emitted its existing large-chunk warning during the successful production build; no new
  bundle failure or warning specific to this change was introduced.
