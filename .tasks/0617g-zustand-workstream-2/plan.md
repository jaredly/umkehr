# Plan: Put Derived Editor Views in the Zustand Store

Last updated: 2026-07-15.

## Goal

Make the example Zustand store the stable owner of package-derived document views and baseline
selection overlays for both editor replicas.

At completion:

- `EditorStoreState` exposes `documentViews.left/right` and
  `baselineOverlayViews.left/right`;
- selection-only actions preserve both document-view identities and change only the affected
  baseline overlay;
- state changes rebuild views with Workstream 1's per-entry identity reuse;
- `createEditorStore` accepts a plugin list and creates one stable registry;
- `StoreBlockRichTextEditor` passes that prebuilt registry into `BlockRichTextEditor`;
- React store consumers can supply an equality function without hand-rolling selector caching;
- focused store tests protect identity behavior across the main runtime paths.

This workstream does not implement per-row subscriptions or make the baseline overlay match live
package-local focus, drag, pending-mark, and annotation-body state.

## Decisions

- Store an explicitly named `baselineOverlayViews` record. These overlays represent displayed
  retained selection plus registry-derived constants with neutral package-local UI inputs. They
  are not authoritative live editor overlays.
- Add an optional prebuilt registry prop to `BlockRichTextEditor`. When supplied, it is the
  authoritative registry; the existing `plugins` prop remains as the controlled compatibility
  path.
- Change `createEditorStore` to accept an optional plugin list, defaulting to
  `defaultBlockEditorPlugins`.
- Create the registry once per store and expose that stable registry through the store state so
  the connected shell can pass the exact object into the package editor.
- Use `useStoreWithEqualityFn` from `zustand/traditional` and add
  `use-sync-external-store` as a direct example dependency.
- Do not add view-version counters. View and entry reference identity are the subscription
  contract.
- Accept duplicate store/package view derivation temporarily and record its removal as a
  deferred Workstream 3 task.

## Phase 1: Registry and Package API Boundary

### Package editor API

Update `packages/block-editor/src/BlockRichTextEditor.tsx`:

1. Add an optional `registry` field to `BlockRichTextEditorProps`, typed as
   `BlockEditorRegistry<DefaultBlockEditorMeta>`.
2. Rename the destructured prop locally, for example to `providedRegistry`, so the rest of the
   component can continue using one `registry` variable.
3. Continue creating a registry from `plugins` with `useMemo` for compatibility consumers.
4. Use `providedRegistry` when supplied; otherwise use the registry created from `plugins`.
5. Keep document compatibility validation, toolbar derivation, command lookup, view derivation,
   and renderer lookup on the selected authoritative registry.
6. Define the precedence clearly: a supplied registry wins over `plugins`. Do not remove or
   rename the existing `plugins` prop.

The fallback `useMemo` must remain unconditional so the component does not violate React hook
ordering if a caller switches between supplied and generated registries.

### Store construction API

Update `examples/block-rich-text/src/editorStore.ts`:

1. Add a `CreateEditorStoreOptions` type with an optional plugin list.
2. Change `createEditorStore()` to `createEditorStore(options = {})`.
3. Default the option to `defaultBlockEditorPlugins`.
4. Create one registry before initial runtime derivation.
5. Add the registry to `EditorStoreState` as immutable configuration. Store actions must never
   replace it.
6. Precompute registry-derived baseline-overlay inputs once:
   - active inline mark types;
   - whether floating annotation destinations are enabled.

Import the builder, registry, plugin, and metadata types from narrow
`@umkehr/block-editor/*` subpaths or re-export them through `editorInternals.ts` if that keeps the
example's existing import boundary clearer. Do not change the package view-builder API.

### Phase verification

- `pnpm --filter @umkehr/block-editor typecheck`
- `pnpm --filter @umkehr/example-block-rich-text build`
- Confirm existing callers that pass only `plugins` still compile.

## Phase 2: Store Document and Baseline Overlay Views

### State shape

Add these editor-specific records to `EditorStoreState`:

```ts
type EditorDocumentViews = Record<EditorId, BlockDocumentView>;
type EditorBaselineOverlayViews = Record<EditorId, EditorOverlayView>;

documentViews: EditorDocumentViews;
baselineOverlayViews: EditorBaselineOverlayViews;
```

Keep the package view objects intact. Do not flatten their maps or arrays into separate root store
fields, and do not copy builder outputs.

### Runtime helper

Extend `runtime(history, transientSelections, previous?)` so it derives views after computing
`demo` and `displayDemo`:

1. Accept the previous runtime/store snapshot needed to access prior per-editor views.
2. Build each document view from the corresponding `displayDemo[editorId].state`, the store's
   registry, and `previous?.documentViews[editorId]`.
3. Build each baseline overlay from:
   - the new per-editor document view;
   - `displayDemo[editorId].selection`;
   - `previous?.baselineOverlayViews[editorId]`;
   - `dragSelection: null`;
   - `activeAnnotationBodySelection: null`;
   - the precomputed floating-destination flag;
   - one stable empty `pendingInlineMarks` object;
   - the precomputed active inline mark types;
   - `hasFocus: false`;
   - `isExtendingSelection: false`.
4. Return `documentViews` and `baselineOverlayViews` with the existing runtime fields.
5. Use explicit `left` and `right` construction unless a helper removes meaningful repetition.

The stable empty pending-marks object should be module- or store-scoped rather than allocated for
each builder call. Workstream 1 can structurally reuse equivalent values, but stable inputs make
the baseline contract easier to inspect.

### Update all runtime call sites

For every Zustand setter that calls `runtime(...)`, pass its current `state` as the previous-view
source:

- selection-only commands;
- state-changing commands;
- cursor changes;
- online/offline toggles and queue flushes;
- history import;
- history reset;
- fixture replacement;
- undo and redo.

Initial store construction passes no previous views.

Do not call `runtime(...)` from unrelated actions. User-id, attachment-only, key-perf,
keystroke-only, status-only, and rainbow-id updates must preserve current view references without
deriving them again.

### Required identity behavior

- Selection-only left update:
  - both document views retain exact identity;
  - left baseline overlay changes;
  - right baseline overlay retains exact identity.
- Online state edit:
  - both affected replica document views rebuild;
  - unchanged block/topology entries retain identity;
  - both overlays point at their new document views.
- Offline state edit:
  - only the affected replica document view rebuilds;
  - the unchanged peer document and baseline overlay retain exact identity.
- Queue flush/replay/import/reset:
  - all view `.state` and `.documentView` provenance matches the current displayed replicas.

### Phase verification

- Add initial and selection-only identity tests before proceeding.
- Run `pnpm --filter @umkehr/block-editor exec vitest run src/editorView.test.ts` to ensure the
  package identity contract remains intact.

## Phase 3: Connect the Shell to the Store Registry

Update `examples/block-rich-text/src/StoreBlockRichTextEditor.tsx`:

1. Read the prebuilt registry from the store.
2. Pass it to `BlockRichTextEditor` through the new `registry` prop.
3. Stop passing `defaultBlockEditorPlugins` from the connected shell.
4. Keep the broad replica and existing stable action callbacks unchanged.

This makes plugin configuration and derived store views share the exact registry object. It does
not yet pass `documentViews` or `baselineOverlayViews` into the package editor, so the package
will continue to build its controlled views internally.

Add or update a focused test proving that `createEditorStore({plugins})` creates the registry used
by the connected editor. At minimum, assert store document-view provenance uses
`store.getState().registry`; preferably exercise a small custom plugin configuration if the
existing fixture document remains compatible with it.

### Phase verification

- `pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx`
- `pnpm --filter @umkehr/example-block-rich-text build`
- Confirm the default two-editor UI still renders and plugin-backed block behavior remains
  available.

## Phase 4: Equality-Aware Store Hook

### Dependency

Update `examples/block-rich-text/package.json` and `pnpm-lock.yaml`:

1. Add `use-sync-external-store` as a direct runtime dependency of the example.
2. Keep the existing Zustand version unless installation requires an unrelated lockfile update.
3. Avoid unrelated dependency upgrades or lockfile churn.

### Hook API

Update `useEditorStore` in `editorStore.ts`:

1. Replace basic `useStore` with `useStoreWithEqualityFn` from `zustand/traditional`.
2. Add an optional equality-function argument while preserving all existing one-argument calls.
3. Keep `useEditorStoreApi` and the vanilla store/provider architecture unchanged.
4. Use `shallow` from Zustand for small composite selectors in tests and future row consumers.
5. Do not add deep equality to store subscriptions.

Stable single-value selectors can continue relying on the default `Object.is`. Composite
selectors that return a fresh object must supply `shallow` or another deliberate equality
function.

### Phase verification

- Add a small React probe test that selects multiple stable view fields with `shallow`.
- Trigger an unrelated store update.
- Assert the probe does not rerender.
- Confirm existing `useEditorStore(selector)` call sites compile unchanged.

## Phase 5: Focused Store Tests and Full Verification

Add `examples/block-rich-text/src/editorStore.test.ts` or `.test.tsx`. Keep identity tests close
to the store rather than expanding the already large app test file.

### Store tests

1. **Initial alignment**
   - Each document view's `.state` is its displayed replica state.
   - Each document view's `.registry` is the store registry.
   - Each baseline overlay points to the matching document view.

2. **Selection-only isolation**
   - Run a no-op command with a changed retained selection.
   - Both document views are exactly reused.
   - Only the affected baseline overlay changes.
   - Unaffected per-block decoration entries are reused where the fixture permits.

3. **Online text edit reuse**
   - Use at least two blocks.
   - Edit one block while both replicas are online.
   - The edited and mirrored document views align with their replica states.
   - The edited block entry changes; an unrelated block entry is reused.
   - Stable topology arrays remain reused for a non-structural edit.

4. **Offline peer isolation and flush**
   - Take one editor offline and edit the other side.
   - The unchanged peer view retains exact identity.
   - Restore connectivity and confirm the queue flush rebuilds and aligns the peer view.

5. **Unrelated store updates**
   - Update user id, rainbow mode, and key perf state.
   - All document and baseline overlay references remain unchanged.

6. **Custom plugin/store registry**
   - Construct a store with an explicit compatible plugin list.
   - Assert the registry is stable and is the provenance registry for every document view.

7. **Equality-aware composite selector**
   - Render a hook/component probe with a fresh composite result and `shallow`.
   - Update unrelated state.
   - Assert no extra probe render occurs.

### Regression verification

Run:

```sh
pnpm --filter @umkehr/block-editor exec vitest run src/editorView.test.ts
pnpm --filter @umkehr/block-editor test
pnpm --filter @umkehr/block-editor typecheck
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/editorStore.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text build
pnpm run typecheck:examples
git diff --check
```

Use the corrected Vitest command shape with no extra `--` before `run`.

### Completion criteria

- All runtime paths produce document and baseline overlay views aligned with `displayDemo`.
- Selection-only updates preserve document-view identity on both editors.
- Unchanged peer and per-block slices retain identity across isolated edits.
- The connected shell and stored views use the same registry object.
- Existing controlled editor behavior and app tests pass.
- Equality-aware composite selectors ignore unrelated store updates.
- No row subscription, annotation, table, or controller refactor is mixed into the change.

## Deferred Tasks

Record these clearly in the implementation log or Workstream 3 handoff; do not quietly expand
this workstream to include them.

1. **Remove duplicate view derivation.** The store and controlled `BlockRichTextEditor` will both
   build document and overlay views after state changes. Workstream 3 should add a store-connected
   package shell or view-input API that consumes the stored document view without creating a
   second derivation owner.
2. **Make overlays authoritative.** Live focus, drag selection, selection extension, pending
   inline marks, and annotation-body selection remain package-local. Workstream 3 should decide
   which inputs move to a controller/store boundary before rows consume overlay decorations.
3. **Implement per-block subscriptions.** Workstream 4 should subscribe rows to stable per-id
   document and overlay entries using the equality-aware hook.
4. **Complete annotation body slices.** Annotation body blocks are not all available through the
   current `blocksById` main-document index; Workstream 5 owns that refinement.
5. **Address table and columns/card topology.** Keep plugin renderer topology changes in
   Workstream 6.
6. **Revive fanout/performance assertions.** Workstream 7 should use stored views and real row
   subscriptions before enforcing the many-block timing and bounded-render targets.
