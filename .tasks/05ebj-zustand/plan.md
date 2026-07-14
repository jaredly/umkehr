# Plan: Adopt Zustand for Targeted Block Rich Text Rendering

## Current Audit

Last checked: July 14, 2026.

- Zustand has not been added yet. `examples/block-rich-text/package.json` has no `zustand` dependency, and there is no `examples/block-rich-text/src/editorStore.ts`.
- `examples/block-rich-text/src/EditorApp.tsx` still owns the broad React state: history, replay cache, displayed/transient selections, attachments, key perf samples, history/undo status, reset signal, rainbow ID mode, and user IDs.
- The editor implementation has moved out of the example. `examples/block-rich-text/src/editorInternals.ts` now re-exports `BlockRichTextEditor` from `packages/block-editor/src/BlockRichTextEditor.tsx`.
- The expensive render derivations are now package-owned inside `BlockRichTextEditor`: formatted blocks, annotation body filtering, annotations, render tree, char IDs, ordered list numbers, resolved selections, selection decorations, block-level decorations, active marks, and recursive block rendering.
- `BlockRichTextEditor` still passes a large `RenderBlockContext` through recursive render helpers, and `EditableBlock`/`RichTextEditableSurface` remain file-local package internals.
- Keypress performance instrumentation already exists through `KeyPerfMonitor`, including tests for text input, paste, DOM selection samples, sample capping, export exclusion, and rainbow IDs.
- `documentFixtures.ts` already has `many-blocks` with 200 short blocks and `deep-list-nesting` with depth 5. It does not yet have a many-row fixture where every row is 5 levels deep.
- `App.test.tsx` already contains a skipped many-block selection timing test: "selects a block in the many blocks fixture in less than 50ms". The updated work should revive or replace that test rather than create a completely separate timing scenario.

## Updated Decisions

- Use Zustand for the example store first. Do not add Zustand to `@umkehr/block-editor` unless the package-level rendering split proves that a package-owned store is unavoidable.
- Treat `@umkehr/block-editor` as the render owner. The example can own history/runtime state, but targeted per-block React updates require package changes or package exports for store-agnostic render primitives.
- Avoid duplicating `BlockRichTextEditor` internals in the example. If internals need to be reused, extract them from `packages/block-editor/src/BlockRichTextEditor.tsx` into package modules and export narrow subpaths from `@umkehr/block-editor`, not from the top-level `umkehr` compatibility entrypoints.
- Keep CRDT command logic pure and continue using existing command/result types.
- Preserve current history behavior: selection-only updates stay outside history.
- Prefer a displayed-selection model inside the store over the current external overlay object. The store can still derive history-persisted selections separately from transient displayed selections.
- Because `materializeFormattedBlocks` returns fresh formatted block objects, identity reuse for per-block snapshots is part of the migration, not an optional optimization.
- Perf target: duration from keypress or selection input to finished render should be under 50ms on large fixtures.
- Keep existing user-facing labels stable. New fixture labels are the only expected visible label additions.
- Keep drag/drop local until the id-based row split makes a store representation clearly simpler.

## Phase 1: Dependency and Example Store Foundation

1. Add `zustand` to `examples/block-rich-text/package.json` and update `pnpm-lock.yaml`.

2. Add `examples/block-rich-text/src/editorStore.ts`.

   The initial store should use `zustand/vanilla` with React hooks layered on top from `zustand`. Keep this store example-local.

3. Define the core store state:

   - `history`
   - replay cache equivalent to the current `replayCacheRef`
   - canonical `demo`
   - displayed/transient selection state per editor
   - current package-editor replica props per editor
   - attachments
   - key perf samples
   - history/undo status strings
   - reset signal
   - rainbow ID flag
   - user IDs

4. Port top-level actions from `EditorApp` into the store:

   - run local editor command
   - update selection without appending history
   - toggle online
   - update history cursor
   - undo/redo
   - reset/import/export history state helpers where practical
   - create/merge attachments
   - record keystrokes
   - record key perf samples
   - replace document from fixture
   - update user ID

5. Keep behavior identical in this phase.

   This phase may still rerender broadly because the package editor still receives changing props. The goal is a correct single source of example state before changing render ownership.

## Phase 2: Package View Extraction

1. Extract a store-agnostic derived view builder from `packages/block-editor/src/BlockRichTextEditor.tsx`.

   The extracted code should compute the values currently derived in the top half of `BlockRichTextEditor`:

   - virtual parents
   - formatted blocks with annotation bodies
   - annotation body ID set
   - visible editor blocks
   - render topology
   - blocks by ID
   - child IDs by parent/block ID
   - ordered root IDs
   - char IDs by block
   - visible block ID set
   - ordered list numbers
   - resolved selection set
   - primary selection
   - selected block type
   - active inline marks
   - decorations by block
   - block-level decorations by block
   - annotations by ID
   - sidebar/popover/footnote annotation ID lists
   - popover text by ID
   - footnote number by ID

2. Keep this extraction behavior-neutral.

   `BlockRichTextEditor` should keep using the extracted builder before the example store starts relying on it. Add focused package tests for the pure builder where practical.

3. Keep the package builder independent of Zustand.

   The builder should be a pure function over state, selection, registry, and editor UI inputs. Zustand-specific identity reuse belongs in the example store or in a tiny reusable helper with no React dependency.

4. Recheck package boundaries after extraction.

   If per-block subscriptions require `EditableBlock`, `RichTextEditableSurface`, or render-node helpers outside `BlockRichTextEditor.tsx`, export narrow package primitives from `@umkehr/block-editor` subpaths. Do not expose broad internal context objects unless there is no narrower stable API.

## Phase 3: Derived Views in the Example Store

1. Add derived view state per editor replica to `editorStore.ts`.

   The store view should wrap the package view builder and keep stable references for unchanged slices.

2. Add identity reuse helpers:

   - reuse unchanged `Map` entries
   - compare char ID arrays
   - compare formatted block snapshots deeply enough for rendering
   - compare render topology ID arrays
   - compare selection decoration objects
   - compare block-level decoration objects
   - compare annotation view slices where needed

3. Optimize selection-only updates as a special path.

   When only displayed selection changes:

   - reuse formatted blocks, topology, annotations, char IDs, ordered list numbers, visible block IDs, and block maps
   - recompute resolved selections and decoration maps
   - preserve decoration map entries for blocks whose decoration did not change
   - update toolbar/active mark state only when the primary selection requires it

4. For text and structural operations, start with broad recompute plus identity reuse.

   Do not attempt fine-grained CRDT op invalidation in the first implementation. Stable per-block snapshots plus selector subscriptions should provide the first meaningful fanout reduction.

## Phase 4: Thin `EditorApp` and Compatibility Bridge

1. Change `EditorApp` to create the store once.

   Use a provider/context only for the store object, not for changing editor state.

2. Replace top-level `useState` and `useMemo` ownership with store selectors.

   Suggested components/selectors:

   - `KeyPerfMonitor` subscribes to key perf samples and rainbow flag
   - history controls subscribe to cursor, action count, status, and fixture/import/reset/export actions
   - keystroke log subscribes to the recent keystroke slice
   - editor grid renders a connected editor for `left` and `right`

3. Add a compatibility connected editor first.

   A first `StoreBlockRichTextEditor` can still select the package editor props and render the existing `BlockRichTextEditor`. This gives a safe checkpoint where state moved to Zustand but broad editor rerenders may still happen.

4. Preserve attachment cleanup behavior.

   The current app revokes attachments on unmount and when replacing/importing history. Keep equivalent lifecycle cleanup in the store shell or store actions.

## Phase 5: Store-Connected Editor Shell

1. Split the package editor into a store-compatible shell and presentational internals.

   The existing `BlockRichTextEditor` can remain as the public controlled component. Add narrower internals that a store-connected wrapper can use without passing full replica objects through the whole tree.

2. Subscribe editor-level UI to editor-level selectors:

   - online state and queued op count
   - undo state/status
   - selected block type
   - active inline marks
   - annotation ID lists
   - active popover IDs/positions
   - root render topology IDs
   - comment sidebar open/collapsed state

3. Keep local state local where it does not cause global block fanout:

   - pending DOM restore refs
   - focus flags
   - text drag gesture refs
   - hover timers
   - slash/link/code/embed popover edit drafts
   - table cell drag state until a store representation is clearly simpler
   - slide deck local UI state unless it becomes a fanout source

4. Replace direct `replica` prop usage in command callbacks with store action access.

   Command callbacks should be stable and read the latest replica from `store.getState()` at execution time.

## Phase 6: Per-Block Subscriptions

1. Introduce a `BlockNode` or `BlockRowContainer` keyed by `editorId` and `blockId`.

2. Replace recursive rendering of formatted block objects with recursive rendering of IDs/topology.

   The document tree should pass IDs and lightweight topology, not fresh formatted block objects or the full render context. Each row subscribes to its own render data.

3. The per-block selector should return a stable object containing only that block's render needs:

   - formatted block snapshot
   - block meta
   - block length
   - char IDs by offset
   - attachment for image blocks
   - selection decoration for this block
   - block-level decoration for this block
   - previous/next editable block IDs and lengths
   - ordered list number
   - relevant drag/drop status for this block
   - relevant annotation/popover/footnote IDs
   - global flags that genuinely affect this block, such as rainbow IDs

4. Use selector equality.

   Use Zustand equality support or `zustand/shallow` so rows are not notified when the selected slice is referentially and structurally unchanged.

5. Keep `EditableBlock` and `RichTextEditableSurface` behavior mostly unchanged at first.

   Their imperative DOM rendering and selection restoration are delicate. Make the subscription boundary around them before refactoring their internals.

6. Move command dispatch out of `RenderBlockContext`.

   Replace the large context object with stable store actions or narrow action hooks. Plugin render contexts can keep their public shape, but their implementation should read by ID and avoid rebuilding child React trees when unrelated rows change.

## Phase 7: Annotation, Table, and Columns Refinement

1. Subscribe annotations by ID.

   Sidebar, footnotes, and floating popovers should render from annotation ID lists and subscribe to each annotation/body view by ID. This avoids rebuilding all annotation UI when unrelated blocks update.

2. Keep table topology ID-based.

   - Table blocks subscribe to row IDs and column count.
   - Row components subscribe to cell IDs.
   - Cells render block rows by ID.
   - Table cell selection and cell drag state should update only affected rows/cells where practical.

3. Keep columns/card topology ID-based.

   The current code models card boards as `columns`, not `kanban`.

   - Column boards subscribe to column IDs.
   - Columns subscribe to card IDs.
   - Cards render child block rows by ID.
   - Drag/drop status should be exposed per affected block/column/card if moved to the store.

4. Keep annotation body editors on the same row subscription path.

   Annotation body block IDs already have a distinct body set. Reuse that distinction so comment body edits do not cause main document block fanout.

## Phase 8: Fixtures and Perf Instrumentation

1. Keep existing fixture coverage.

   Already present:

   - `many-blocks`: 200 short blocks
   - `deep-list-nesting`: one 5-level nested list chain

2. Add the missing scale/depth fixture.

   Add a fixture with many visible rows and 5-level nesting per row. Keep it readable enough for manual use, but large enough to make render fanout obvious.

3. Update `documentFixtures.test.ts`.

   Assert the new fixture imports, has the expected total block count, and has depth 5.

4. Add render fanout instrumentation.

   A low-risk approach is a test-only render counter callback or module-level test hook around `EditableBlock` or `RichTextEditableSurface`. Because these components are now package internals, this may require a narrow package test hook or exported test utility.

5. Revive the skipped many-block selection timing test.

   Use the existing skipped `App.test.tsx` case as the starting point. After the store-connected row path lands, unskip or replace it with a test that:

   - loads `many-blocks` or the new deep scale fixture
   - resets render counters after initial load
   - performs a caret move or block selection
   - asserts elapsed time is under 50ms
   - asserts rerendered block surfaces are clearly less than all visible blocks

6. Keep the current command-layer perf tests.

   `typingPerf.test.ts` measures command performance and should continue to pass, but it does not prove React render fanout. Do not treat it as a substitute for row render counters.

## Phase 9: Verification and Cleanup

1. Run focused tests frequently during migration:

   - `pnpm exec vitest -- run examples/block-rich-text/src/documentFixtures.test.ts`
   - `pnpm exec vitest -- run examples/block-rich-text/src/typingPerf.test.ts`
   - `pnpm exec vitest -- run examples/block-rich-text/src/App.test.tsx`
   - `pnpm --filter @umkehr/block-editor test`

2. Run typechecking/build checks:

   - `pnpm --filter @umkehr/block-editor typecheck`
   - `pnpm --filter @umkehr/example-block-rich-text build`

3. Manual smoke checks:

   - type text in both editors
   - move caret with arrows and mouse
   - create cross-block range selections
   - use multi-selection
   - select and edit table cells
   - drag blocks
   - edit comments/sidebar annotations
   - verify footnotes and popovers
   - edit code, preview, image, table, columns, and slide blocks
   - undo/redo
   - import/export history
   - toggle editor online/offline and flush queued ops

4. Clean up old state plumbing after tests pass.

   Remove now-unused overlay helpers, broad prop threading, and stale memoization that the store has replaced.

## Implementation Notes

- Do not optimize command-layer CRDT performance as part of this task unless a test exposes a regression introduced by the store migration.
- Avoid changing behavior and state architecture in the same edit when possible. Move first, then narrow subscriptions.
- Zustand will only help if selectors return stable references. Treat identity reuse as part of correctness for this migration.
- The current package/plugin architecture is now part of the plan. Update table, annotation, columns, slides, and destination renderer integration through narrow package APIs instead of copying package code into the example.
- Keep user-visible app behavior and existing fixture labels stable except for newly added fixtures.
