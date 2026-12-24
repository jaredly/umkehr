# Implementation Log

Last updated: 2026-07-15.

## Phase 1: Registry and Package API Boundary

- Started Phase 1.
- Added an optional prebuilt registry prop to `BlockRichTextEditor`; a supplied registry takes
  precedence while the existing plugin-list fallback remains available.
- Added plugin options to `createEditorStore` and created one stable registry per store.
- Exposed the registry as immutable store configuration for the connected shell and derived
  views.
- Verification: `pnpm --filter @umkehr/block-editor typecheck` passed.
- Verification: `pnpm --filter @umkehr/example-block-rich-text build` passed with the existing
  Vite large-chunk warning.

Phase 1 complete.

## Phase 2: Store Document and Baseline Overlay Views

- Started Phase 2.
- Added per-editor document and explicitly baseline overlay view records to the store state.
- Added one stable empty pending-marks input and precomputed registry-derived overlay inputs.
- Extended runtime derivation to build both view layers with previous-view reuse.
- Threaded the current store snapshot into every history, selection, connectivity, fixture, and
  undo/redo runtime derivation path.
- Added a focused store test for initial view provenance and selection-only identity isolation.
- Verification: example TypeScript compilation passed.
- Verification: the five package `editorView` tests passed.
- Verification: the initial store derived-view test passed.

Phase 2 complete.

## Phase 3: Connect the Shell to the Store Registry

- Started Phase 3.
- Updated the connected editor to select the store's prebuilt registry and pass it to the package
  editor instead of passing the default plugin list.
- Verification: focused app tests passed with 261 tests and 1 existing skip.
- Verification: the example production build passed with the existing Vite large-chunk warning.

Issue: the first example build after adding the registry prop failed because the example resolves
the package API through generated `dist` declarations, and the earlier package typecheck was
no-emit. Workaround: ran the package build to refresh declarations, then reran the example build
successfully.

Phase 3 complete.

## Phase 4: Equality-Aware Store Hook

- Started Phase 4.
- Added `use-sync-external-store` as a direct example dependency.
- Replaced the basic Zustand React hook with `useStoreWithEqualityFn` and added an optional
  equality-function argument without changing existing call sites.
- Added a composite-selector render test using Zustand `shallow`.
- Verification: example TypeScript compilation passed.
- Verification: the equality-aware store tests passed.

Issue: the first equality-hook probe failed with `document is not defined` because focused store
tests use the Node environment by default. Workaround: imported the repository's existing
`@umkehr/integration-tests/test-dom` harness in the store test, matching `App.test.tsx`.

Phase 4 complete.

## Phase 5: Focused Store Tests and Full Verification

- Started Phase 5.
- Expanded store tests to cover online mirrored edits, unchanged block/topology identity, offline
  peer isolation, queue flush alignment, unrelated store updates, and custom plugin registry
  provenance.
- Targeted store suite passed with 6 tests.
- Verification: `@umkehr/block-editor` passed 100 tests and package typecheck.
- Verification: focused example app tests passed with 261 tests and 1 existing skip.
- Verification: the example production build passed with the existing Vite large-chunk warning.
- Verification: configured example workspace typechecks passed.
- Verification: `git diff --check` passed.

Issue: `pnpm add` reported the repository's existing peer-dependency warning summary while adding
`use-sync-external-store`; dependency resolution and installation completed successfully.

Phase 5 complete.

## Deferred Tasks

- Workstream 3 should remove the temporary duplicate view derivation between the store and the
  controlled package editor.
- Workstream 3 should establish authoritative live overlays before rows consume focus, drag,
  pending-mark, or annotation-body decorations.
- Later workstreams retain ownership of per-block subscriptions, annotation body slices,
  table/columns topology, and render-fanout performance assertions.
