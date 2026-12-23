# Further Work: Complete Targeted Zustand Rendering

Last updated: 2026-07-15.

## Current State

The migration has a solid foundation, but it is not yet the full targeted-rendering architecture.

Completed or mostly completed:

- `examples/block-rich-text` has an example-local vanilla Zustand store in `src/editorStore.ts`.
- `EditorApp` is thin and no longer owns editor runtime state directly.
- `StoreBlockRichTextEditor` bridges the example store to the existing package editor.
- `packages/block-editor/src/editorView.ts` extracts a pure-ish derived view builder with identity reuse.
- `BlockRichTextEditor` consumes the extracted view builder.
- The derived view exposes id topology: `blocksById`, `childIdsByBlockId`, and `orderedRootIds`.
- Recursive rendering now has a keyed `BlockNode` component boundary.
- Annotation sidebar/footer rendering now starts from annotation ids.
- Test-only render instrumentation exists for `editable-block` and `editable-surface` renders.
- `many-nested-rows` adds a 300-block, 5-level-deep stress fixture.

The major missing piece is that rows still do not subscribe independently to Zustand slices. The current app still renders the package-controlled `BlockRichTextEditor`, which receives broad props and keeps most editor UI state internally. `BlockNode` is only a safe boundary, not yet a memoized or store-subscribed row.

## Definition of Done

The task is really complete when all of these are true:

- Selection-only changes in a large fixture do not rerender every visible block surface.
- A block text edit rerenders only the edited block row, the mirrored remote row where applicable, and any rows whose derived rendering actually changed.
- Annotation body edits do not fan out across the main document blocks.
- Tables and column/card boards render from id topology, so row/cell/card changes do not rebuild whole subtrees.
- The skipped many-block selection timing test is revived or replaced by an equivalent fanout/timing test.
- Render instrumentation has bounded fanout assertions, not just a smoke test.
- The compatibility broad render path is either removed or clearly isolated as a controlled public fallback.
- Verification commands pass consistently with the correct Vitest invocation shape.

## Important Correction

Use this Vitest command shape for targeted example tests:

```sh
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
```

Do not use:

```sh
pnpm --filter @umkehr/example-block-rich-text exec vitest -- run src/App.test.tsx
```

The extra `--` is passed through and causes Vitest to ignore the file filter, which runs all example tests and makes timing failures look unrelated.

## Workstream 1: Split The View Builder Into Store-Friendly Layers

The current `buildBlockEditorView` mixes state-derived document data with editor-local UI inputs:

- CRDT state and registry derived data: formatted blocks, topology, annotations, char ids, list numbers.
- Selection/UI overlay data: drag selection, focus state, pending inline marks, active annotation body selection, active marks, decorations.

To support Zustand row selectors cleanly:

1. Split `editorView.ts` into two layers:
   - `buildBlockDocumentView`: state + registry only.
   - `buildEditorOverlayView`: document view + retained/displayed selection + local UI inputs.
2. Keep identity reuse at both layers:
   - document layer reuses block snapshots, topology ids, char ids, annotations, and maps.
   - overlay layer reuses selection entries and per-block decoration entries.
3. Add focused package tests for the pure builder:
   - selection-only rebuild reuses document-layer references.
   - text edit reuses unchanged block entries.
   - annotation edit reuses unrelated annotation and block entries.
   - topology ids remain stable when unchanged.

This split avoids forcing package-local UI state into the example store too early.

## Workstream 2: Put Derived Views In The Zustand Store

The example store currently stores `demo` and `displayDemo`, but not the derived views rows need to subscribe to.

Add store state similar to:

- `documentViews.left/right`
- `overlayViews.left/right`
- `viewVersions.left/right` if useful for debugging or selectors

Update store runtime derivation so that:

1. State-changing history actions rebuild document views with previous-view reuse.
2. Selection-only changes reuse document views and rebuild only overlay/decorations.
3. Store selectors can read stable row data without calling package derivation inside React render.

Use equality-aware subscriptions. For a vanilla store, use either:

- `useStoreWithEqualityFn` from `zustand/traditional`, or
- `subscribeWithSelector` plus a small local hook, if avoiding `traditional` is preferable.

Do not rely on selectors returning new object literals without an equality function.

## Workstream 3: Stabilize The Editor Shell And Command Callbacks

Rows cannot safely skip rerenders while event handlers close over changing package-local state.

The large `RenderBlockContext` still carries many changing values and callbacks. Before memoizing row components:

1. Extract a narrow editor controller object:
   - stable command dispatch methods
   - stable selection movement methods
   - stable annotation/popup methods where possible
2. Use a `useEvent`-style helper for callbacks that must read latest local state without changing identity every render.
3. Move per-block local UI maps to a subscription-friendly place where needed:
   - poll mode by block
   - slide deck UI by block
   - orphan slide display mode by block
   - drag/drop status if it causes row fanout
4. Keep DOM restore refs, focus flags, and hover timers local unless they block row memoization.
5. Replace broad `replica` prop threading inside command paths with store reads where rows need command access.

The goal is not to move every local variable into Zustand. The goal is to ensure a row can receive stable actions and subscribe to only its own changing data.

## Workstream 4: Implement Real Per-Block Subscriptions

Once views and callbacks are stable, replace object-recursive rendering with id-recursive rendering.

Add a row container shaped roughly like:

- `StoreBlockNode editorId blockId`
- subscribes to child ids for recursion
- subscribes to a per-block render slice
- renders `EditableBlock` with the existing imperative editable surface unchanged

The per-block selector should include only:

- formatted block snapshot
- block meta and style
- block text length
- char ids by offset
- attachment for image blocks, if relevant
- selection decoration for this block
- block-level decoration for this block
- previous/next editable block ids and lengths
- ordered list number
- per-block drag/drop state
- relevant annotation/popover/footnote ids
- global flags that really affect the block, such as rainbow ids

Avoid passing these through a changing mega-context:

- all blocks
- full annotation maps
- full footnote maps where only a subset is needed
- full attachments map where only one attachment is needed
- fresh command callback objects

Use render instrumentation to confirm row fanout before tightening timing budgets.

## Workstream 5: Finish Annotation Subscriptions

Annotation destinations now start from ids, but annotation body rendering still needs more work.

Remaining tasks:

1. Add annotation view slices by id in the derived view/store.
2. Make sidebar cards subscribe by annotation id.
3. Make footnote items subscribe by annotation id.
4. Make floating popovers subscribe by active popover id and annotation id.
5. Put annotation body blocks on the same block-row subscription path as document blocks.
6. Stop recomputing `materializeFormattedBlocks` inside `AnnotationBodyBlock` for visible body ids; use derived view data instead.
7. Add a test that editing a comment body does not rerender unrelated main document block surfaces.

## Workstream 6: Table And Column/Card Topology

The current plugin renderers still receive node objects and render children through broad context helpers.

Tables should become id-topology driven:

- table block subscribes to row ids and column count
- row component subscribes to cell ids
- cell component renders child block ids
- table cell selection only rerenders affected rows/cells where practical

Columns/card boards should become id-topology driven:

- board subscribes to column ids
- column subscribes to card ids
- card renders child block ids
- drag/drop status is exposed per affected block/column/card if moved to store

This likely requires extending the plugin render context with narrow id-based helpers, while preserving the existing public plugin API or adding compatibility adapters.

## Workstream 7: Fanout And Perf Tests

The render instrumentation currently proves only that counters fire. Add assertions after real row subscriptions are in place.

Recommended tests:

1. Selection-only fanout on `many-blocks`
   - load fixture
   - reset render counters
   - select or move caret in one block
   - assert elapsed under 50ms
   - assert editable surface rerenders are bounded and much less than visible block count

2. Selection-only fanout on `many-nested-rows`
   - same shape, but target a deep child
   - assert unaffected sibling rows do not rerender

3. Text edit fanout
   - edit one block in a large fixture
   - assert only the local edited row and synced remote row, plus truly dependent rows, rerender

4. Annotation body fanout
   - create or load an annotation
   - reset counters
   - edit annotation body
   - assert main document rows stay bounded

5. Table cell selection/edit fanout
   - load a table fixture
   - move cell selection or edit one cell
   - assert unrelated rows/cells do not rerender

Revive or replace the skipped test:

- `selects a block in the many blocks fixture in less than 50ms`

Prefer asserting both elapsed time and render counts. Render count failures are usually easier to debug than raw timing failures.

## Workstream 8: Cleanup After The Real Split

After row subscriptions are working:

1. Remove stale broad prop threading from `BlockRichTextEditor`.
2. Remove or isolate the old recursive object-render helpers.
3. Remove unused overlay or memoization helpers that the store has replaced.
4. Keep the controlled `BlockRichTextEditor` public API working if package consumers still need it.
5. Update `plan.md` phase status and phase numbering so it matches the actual implementation path.
6. Keep `implementation-log.md` concise; move long future explanations into this file.

## Verification Checklist

Run these frequently:

```sh
pnpm --filter @umkehr/block-editor build
pnpm --filter @umkehr/block-editor test
pnpm --filter @umkehr/block-editor typecheck
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/documentFixtures.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/typingPerf.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text build
pnpm run typecheck:examples
```

Manual smoke checks still matter because selection restoration and drag/drop are delicate:

- type in both editors
- arrow and mouse caret movement
- cross-block range selection
- multi-selection
- table cell selection and editing
- block drag/drop
- comments/sidebar annotations
- footnotes and popovers
- code, preview, image, table, columns/cards, polls, and slides
- undo/redo
- import/export history
- online/offline queueing and flush

## Suggested Next Step

Start with Workstream 1 and split `editorView.ts` into document-derived and overlay-derived builders. That gives the store a clean, stable unit to own without immediately moving every package-local UI concern into Zustand. After that, add `documentViews` to `editorStore.ts` and write a small identity-reuse test before touching row rendering again.
