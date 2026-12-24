# Plan: Split the Block Editor View Builder into Store-Friendly Layers

Last updated: 2026-07-15.

## Goal

Complete Workstream 1 from `.tasks/05ebj-zustand/further-work.md` by replacing the combined
`buildBlockEditorView` builder with two independently reusable layers:

- `buildBlockDocumentView`: CRDT state and registry-derived data only.
- `buildEditorOverlayView`: selection and editor-local UI data derived over a document view.

The result must give the later Zustand work a stable document snapshot that remains referentially
identical during selection-only updates, while retaining the existing per-entry identity reuse
when document or overlay data changes.

## Decisions

- Backward compatibility is not required because the package has not been published. Remove the
  combined `buildBlockEditorView` API rather than keeping a compatibility wrapper.
- Put readonly source `state` and `registry` references on `BlockDocumentView` so provenance is
  explicit and overlay inputs cannot be mismatched.
- Treat the two layer builders and types as the canonical API. Do not create or store a flattened
  combined view.
- Return the previous whole overlay view when its document view and all derived outputs are
  unchanged.
- Keep the builder tied to `DefaultBlockEditorMeta`; generic metadata support is out of scope.
- Keep the current annotation representation. A separate annotation body block index belongs to
  the later annotation subscription workstream.
- Use small package-local test fixtures. Do not import fixtures from the example package.
- Keep Zustand out of `@umkehr/block-editor`; this workstream produces store-agnostic builders.

## Scope

Primary files:

- `packages/block-editor/src/editorView.ts`
- `packages/block-editor/src/BlockRichTextEditor.tsx`
- `packages/block-editor/src/editorView.test.ts` (new)

Expected changes are package-local. The example is an integration verification target, but
`examples/block-rich-text/src/editorStore.ts` must not start owning document or overlay views in
this workstream.

Out of scope:

- Zustand store fields or selectors for derived views.
- Per-block React subscriptions or row memoization.
- Moving package-local editor UI state into Zustand.
- Op-aware or incremental document derivation.
- New annotation body, table, or columns/card indexes.
- Render fanout or timing assertions.
- Changes to selection restoration, drag/drop, or editable-surface behavior.

## Phase 1: Extract the Document View

Status: completed.

### Types and API

1. Add `BlockDocumentViewInput` with:
   - `state`
   - `registry`
   - optional `previousView`
2. Add `BlockDocumentView` containing readonly `state` and `registry` provenance plus all current
   document-derived fields:
   - virtual parents
   - formatted document and annotation body blocks
   - annotation body ids
   - visible document blocks
   - rendered annotation collections and maps
   - popover text and footnote number maps
   - block-by-id and topology indexes
   - render tree
   - character ids
   - visible block ids
   - ordered-list numbers
3. Export `buildBlockDocumentView` from `editorView.ts`.

### Derivation and reuse

1. Move the existing `buildStateDerivedView` logic into the document builder without changing
   derivation semantics.
2. Remove `BlockEditorViewSource` and the module-private `viewSources` `WeakMap`.
3. If `previousView.state === state` and `previousView.registry === registry`, return the exact
   previous document view before doing document derivation work.
4. When the state changes, pass the previous document view through the existing reuse helpers so
   unchanged values retain identity:
   - formatted block entries
   - annotation entries and maps
   - topology id arrays and maps
   - render-tree nodes
   - character-id arrays
   - visible-id sets
   - ordered-list entries
5. Keep `buildRenderTree`, topology indexing, equality functions, and general reuse helpers in
   `editorView.ts`; do not introduce a second utility module unless extraction materially
   improves readability.

### Acceptance criteria

- The document builder has no selection, focus, drag, pending-mark, or local UI inputs.
- Identical state and registry references return the exact previous `BlockDocumentView` object.
- A changed state produces a new document view but retains equal per-id values and whole
  collections where the current reuse rules allow it.
- No `WeakMap` or hidden source registry is needed to validate previous document views.

## Phase 2: Extract the Overlay View

Status: completed.

### Types and API

1. Add `EditorOverlayViewInput` with:
   - `documentView`
   - retained/displayed `selection`
   - optional `previousView`
   - `dragSelection`
   - `activeAnnotationBodySelection`
   - `floatingDestinationEnabled`
   - `pendingInlineMarks`
   - `activeInlineMarkTypes`
   - `hasFocus`
   - `isExtendingSelection`
2. Add `EditorOverlayView` containing a readonly `documentView` reference plus:
   - retained and displayed resolved selection sets
   - primary and selected-popover selections
   - selected popover ids and key
   - selected block type
   - active inline marks
   - per-block text selection decorations
   - per-block block-level decorations
3. Export `buildEditorOverlayView` from `editorView.ts`.

### Derivation and reuse

1. Move the selection/UI derivation from `buildBlockEditorView` into the overlay builder.
2. Read state, registry, formatted blocks, annotations, and lookup maps from `documentView`; do not
   accept duplicate state or registry arguments.
3. Preserve the existing structural reuse for:
   - selection-set entries
   - primary and popover selections
   - selected popover id arrays
   - active inline marks
   - per-block selection decorations
   - per-block block-level decorations
4. Add a final equality/reuse check that returns the previous whole overlay view when:
   - `documentView` is identical; and
   - every derived overlay output is referentially or primitively unchanged.
5. Do not require the retained-selection input object itself to be referentially identical when
   resolved selection output is structurally unchanged.

### Acceptance criteria

- The overlay builder accepts one authoritative document view and cannot be paired with a
  separate, mismatched state or registry.
- Moving a selection changes only the overlay layer.
- Unaffected decoration map entries retain identity.
- Rebuilding an equivalent overlay can return the exact previous overlay object.
- There is no remaining combined `BlockEditorView`, `BlockEditorViewInput`, or
  `buildBlockEditorView` API.

## Phase 3: Integrate the Two Layers in `BlockRichTextEditor`

Status: completed.

1. Replace the combined builder import with the new builders and view types.
2. Replace `previousEditorViewRef` with:
   - `previousDocumentViewRef`
   - `previousOverlayViewRef`
3. Memoize the document view from only `replica.state` and `registry`.
4. Memoize the overlay view from the document view, `replica.selection`, and existing overlay/UI
   inputs.
5. Update the effects that commit the previous view refs while preserving their current timing.
6. Destructure document-derived fields from `documentView` and overlay-derived fields from
   `overlayView`.
7. Leave downstream render contexts, callbacks, local state, selection restoration, and plugin
   behavior unchanged.
8. Remove stale combined-view imports, variables, and types.

### Acceptance criteria

- Selection, focus, drag, annotation-body selection, and pending-mark changes do not invoke the
  document builder through the component's memo dependency graph.
- A replica state or registry change rebuilds the document layer and then the overlay layer.
- `BlockRichTextEditor` produces the same visible behavior and continues to use the existing
  controlled props API.
- No flattened combined view is allocated in the normal component path.

## Phase 4: Add Focused Identity Tests

Status: completed.

Create `packages/block-editor/src/editorView.test.ts` with a deterministic package-local fixture.
Use package and CRDT APIs such as `initialStateWithMeta`, `cachedState`, `paragraphMeta`, text and
block commands, `createBlockEditorRegistry(defaultBlockEditorPlugins)`, retained selection
helpers, and annotation commands. Use a deterministic monotonic command timestamp generator.

### Required cases

1. Selection-only rebuild:
   - Build a document view and overlay.
   - Change the retained selection without changing state.
   - Assert the next document view is the exact same object with `toBe`.
   - Assert the overlay changes only when its derived output changes.
2. Equivalent overlay rebuild:
   - Recreate equivalent retained-selection input.
   - Assert structurally equal selection entries and decorations are reused.
   - Assert the whole overlay view is reused when all outputs are unchanged.
3. Text edit:
   - Edit block A in a document with at least blocks A and B.
   - Assert A's formatted block entry changes.
   - Assert B's formatted block entry is identical.
   - Assert stable topology ids retain identity.
4. Annotation-body edit:
   - Create at least two annotations and body blocks.
   - Edit only the first body.
   - Assert the edited annotation entry changes.
   - Assert the unrelated annotation and main-document block entries are identical.
   - Assert document topology ids remain stable.
5. Structural topology change:
   - Insert, move, or delete one block.
   - Assert the affected root/parent id array changes.
   - Assert unrelated parent id arrays remain identical.

### Test quality requirements

- Use `toBe` for identity contracts and `toEqual` only for value/shape checks.
- Assert both changed and unchanged identities so a builder that incorrectly reuses everything
  cannot pass.
- Keep fixtures small and deterministic; scale and DOM fanout belong to later example tests.
- Avoid snapshots for identity behavior.

### Acceptance criteria

- Every identity guarantee needed by later Zustand selectors has a direct package test.
- Annotation-body isolation is tested independently from annotation resolution/removal, which
  legitimately changes main-document marks.
- Tests fail if document derivation is accidentally coupled back to selection/local UI inputs.

## Phase 5: Verification and Cleanup

Status: completed.

1. Search for removed combined API names and delete stale references:

```sh
rg -n "BlockEditorView|BlockEditorViewInput|buildBlockEditorView|viewSources" \
  packages/block-editor examples/block-rich-text
```

2. Run package verification:

```sh
pnpm --filter @umkehr/block-editor build
pnpm --filter @umkehr/block-editor test
pnpm --filter @umkehr/block-editor typecheck
```

3. Run integration verification with the corrected Vitest command shape:

```sh
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text build
pnpm run typecheck:examples
```

4. If an integration failure is selection/DOM related, verify the split did not change effect
   timing or selection restoration before changing builder semantics.
5. Record the implemented API and verification results in the task's implementation log if one
   is created during execution.

### Manual smoke checks

Because the change touches the central editor derivation boundary, manually verify:

- caret movement and mouse selection;
- cross-block range and multi-selection behavior;
- typing in both replicas;
- drag selection;
- pending inline marks and toolbar state;
- sidebar annotation selection and annotation body editing;
- footnotes and floating annotation popovers;
- table cell selection;
- undo and redo.

### Completion criteria

Workstream 1 is complete when:

- the combined builder and hidden provenance cache are removed;
- the document and overlay builders are independently callable and store-agnostic;
- document identity is stable across selection-only/local UI updates;
- unchanged per-block, per-annotation, topology, selection, and decoration values retain identity;
- `BlockRichTextEditor` consumes the split layers without behavior changes;
- focused identity tests cover selection-only, text, annotation-body, and topology changes; and
- all package and focused example verification commands pass.

## Follow-On Boundary

After this plan is complete, Workstream 2 can add `documentViews.left/right` and
`overlayViews.left/right` to `examples/block-rich-text/src/editorStore.ts`. It should import the
canonical builders from the narrow `@umkehr/block-editor/editorView` subpath (or re-export that
subpath through `editorInternals.ts`) and must reuse the document views produced here rather than
reimplementing package derivation.
