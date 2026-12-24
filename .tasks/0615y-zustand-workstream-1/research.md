# Research: Split the Block Editor View Builder into Store-Friendly Layers

Last updated: 2026-07-15.

## Scope

This document investigates Workstream 1 from
`.tasks/05ebj-zustand/further-work.md`: split the package-level editor view builder into a
document layer and an editor overlay layer, while preserving stable identities for future
Zustand selectors.

This workstream is an enabling refactor. It does not by itself add derived views to the example
store or stop block rows from rerendering. Those are Workstreams 2 and 4. Its job is to give the
store a state-and-registry-only snapshot that can remain unchanged during selection and local UI
updates.

## Conclusion

The split is both feasible and appropriately scoped to
`packages/block-editor/src/editorView.ts` plus its only current caller in
`packages/block-editor/src/BlockRichTextEditor.tsx`.

Recommended shape:

1. Add `buildBlockDocumentView`, whose inputs are `state`, `registry`, and an optional previous
   document view.
2. Add `buildEditorOverlayView`, whose inputs are the document view, retained/displayed
   selection, local editor UI inputs, and an optional previous overlay view.
3. Make source provenance explicit on the document view instead of keeping it in the current
   module-private `WeakMap`.
4. Have `BlockRichTextEditor` memoize the two layers separately.
5. Keep `buildBlockEditorView` temporarily as a flattened compatibility wrapper if the existing
   `@umkehr/block-editor/editorView` subpath is considered public.
6. Add a focused `editorView.test.ts` package test file before putting these views into Zustand.

The important invariant is stronger than "the values are equal": selection-only changes must
keep the same `BlockDocumentView` object, and state changes must preserve unchanged per-id values
inside its maps and arrays.

## Current Implementation

### Builder ownership

`packages/block-editor/src/editorView.ts` currently exports one combined builder:

```ts
buildBlockEditorView({
    state,
    selection,
    registry,
    previousView,
    dragSelection,
    activeAnnotationBodySelection,
    floatingDestinationEnabled,
    pendingInlineMarks,
    activeInlineMarkTypes,
    hasFocus,
    isExtendingSelection,
})
```

The result mixes two different lifetimes:

- Document-derived values change when the CRDT state or plugin registry changes.
- Overlay values change with retained selection, drag selection, focus, pending marks, and
  annotation-body selection.

`BlockRichTextEditor` is the only in-repo caller. It creates the registry with `useMemo`, keeps a
single previous combined view in a ref, and rebuilds the combined view whenever any document or
overlay input changes.

The example store in `examples/block-rich-text/src/editorStore.ts` currently owns `demo` and
`displayDemo`, but no package-derived document or overlay views. The connected editor still
selects a broad replica and passes it to the controlled package editor.

### Existing identity reuse

The current builder already contains useful reuse behavior:

- If the previous view was built from the identical state and registry references, all
  state-derived fields are reused without recomputation.
- When the state reference changes, formatted blocks are reused by block id and structural
  equality.
- Annotation entries, map values, character-id arrays, topology arrays, render-tree nodes,
  selection entries, active marks, and per-block decoration entries are reused when equal.
- Whole maps and arrays are reused when their entries and ordering are unchanged.

This logic should move, not be rewritten. The main problem is ownership: the state-derived
references live only as fields of a newly allocated combined view.

Source identity is currently recorded in:

```ts
const viewSources = new WeakMap<BlockEditorView, BlockEditorViewSource>();
```

That makes reuse depend on the previous object having been produced by the same module instance.
It also leaves the future store without an explicit way to validate that a document view belongs
to a given state and registry.

### Missing focused tests

There is no `packages/block-editor/src/editorView.test.ts`. Existing package tests exercise the
lower-level CRDT, plugin, selection, and rendering helpers, while example tests exercise the full
editor. The identity behavior in `editorView.ts` is therefore not directly protected.

## Field Classification

### Document view

These fields depend only on CRDT state and registry and should move to `BlockDocumentView`:

- `virtualParents`
- `blocksWithAnnotationBodies`
- `annotationBodyIds`
- `blocks`
- `annotations`
- `sidebarAnnotations`
- `sidebarAnnotationKey`
- `annotationsById`
- `popoverAnnotationsById`
- `popoverTextById`
- `footnoteNumberById`
- `blocksById`
- `childIdsByBlockId`
- `orderedRootIds`
- `renderTree`
- `charIdsByBlock`
- `visibleBlockIdSet`
- `orderedListNumbers`

Rendered annotation presentation data belongs here even though it is used by UI. Its value is
entirely state/registry-derived; putting it in the overlay would cause annotation selectors to be
rebuilt on selection-only changes.

### Overlay view

These fields depend on selection or local editor UI and should move to `EditorOverlayView`:

- `retainedResolvedSelectionSet`
- `resolvedSelectionSet`
- `primaryResolvedSelection`
- `selectedPopoverSelection`
- `selectedPopoverIds`
- `selectedPopoverIdsKey`
- `selectedBlockType`
- `activeInlineMarks`
- `decorationsByBlock`
- `blockLevelDecorationsByBlock`

The overlay builder still requires access to both state and registry. They are used for retained
selection resolution, selection-plugin behavior, focused block metadata, active inline marks,
and decorations. Passing only the current derived fields is not sufficient.

## Recommended API

The exact spelling can change during implementation, but the ownership should look like this:

```ts
export type BlockDocumentViewInput = {
    state: CachedState<DefaultBlockEditorMeta>;
    registry: BlockEditorRegistry<DefaultBlockEditorMeta>;
    previousView?: BlockDocumentView | null;
};

export type BlockDocumentView = {
    readonly state: CachedState<DefaultBlockEditorMeta>;
    readonly registry: BlockEditorRegistry<DefaultBlockEditorMeta>;
    // Existing document-derived fields.
};

export type EditorOverlayViewInput = {
    documentView: BlockDocumentView;
    selection: RetainedSelectionSet;
    previousView?: EditorOverlayView | null;
    dragSelection: EditorSelection | null;
    activeAnnotationBodySelection: EditorSelection | null;
    floatingDestinationEnabled: boolean;
    pendingInlineMarks: PendingInlineMarks;
    activeInlineMarkTypes: readonly BareInlineMark[];
    hasFocus: boolean;
    isExtendingSelection: boolean;
};

export type EditorOverlayView = {
    readonly documentView: BlockDocumentView;
    // Existing overlay-derived fields.
};
```

Explicit source references are preferable to another `WeakMap`:

- The overlay builder cannot accidentally combine a document view with a different state or
  registry.
- The store can inspect provenance during development and tests.
- Exact document reuse becomes a normal comparison:

```ts
if (previousView?.state === state && previousView.registry === registry) {
    return previousView;
}
```

- Keeping a state reference does not materially increase retention; the formatted blocks,
  annotations, and virtual-parent derivation already originate from and retain data associated
  with that state.

The source fields should not be selected by block rows. They exist to bind the derived snapshot,
not as a substitute for narrow store slices.

### Compatibility wrapper

`editorView.ts` is not re-exported from the package root, but the package's `./*` export pattern
makes `@umkehr/block-editor/editorView` importable. Removing the combined builder may therefore
break an untracked consumer.

The conservative option is to retain `buildBlockEditorView` for now. It can build the two layers
and return the current flattened fields, plus layer references if needed to recover previous
views. `BlockRichTextEditor` itself should use the two builders directly so the compatibility
object is not on the performance path. The wrapper can be removed in Workstream 8 after deciding
whether the subpath is supported API.

## Identity Rules

### Document layer

The document builder should preserve these rules:

1. Identical state and registry references return the exact previous document view.
2. A text edit replaces the edited formatted block entry and reuses unrelated block entries.
3. A non-structural edit reuses `orderedRootIds` and every unchanged `childIdsByBlockId` array.
4. Unchanged character-id arrays and ordered-list number entries retain identity.
5. An annotation-body edit replaces the edited body block and annotation entry while reusing
   unrelated main-document blocks and annotation entries.
6. Whole maps and arrays retain identity when their membership, order, and values are unchanged.

Returning the previous whole document object for identical sources is important for the future
store. It permits a selector such as `state.documentViews.left` to remain silent during an
overlay-only update.

### Overlay layer

Move the existing selection and decoration reuse helpers to the overlay path and preserve:

- unchanged retained/resolved selection entries;
- unchanged primary and popover selections;
- unchanged active inline mark objects;
- unchanged per-block selection decoration entries;
- unchanged per-block block-level decoration entries;
- unchanged selected popover id arrays.

After computing the next overlay, it is also reasonable to return the previous whole overlay view
when the document reference and every output field are unchanged. That is useful for toolbar and
popover selectors, though per-entry reuse is the required behavior.

Overlay reuse should not require identical retained-selection object references. The example can
recreate a retained selection object with equivalent resolved positions during history replay.
The existing structural selection comparisons are valuable and should remain.

## `BlockRichTextEditor` Integration

Use two memoized derivations and two previous-view refs:

1. Build the document view from `replica.state` and `registry` only.
2. Build the overlay from the document view, `replica.selection`, and the existing local UI
   inputs.
3. Destructure document and overlay fields separately, or combine them only as a local
   compatibility value after both builders have run.

This has two benefits:

- React does not invoke the document builder when only focus, drag state, pending marks, or
  selection changes.
- Workstream 2 can call `buildBlockDocumentView` in the Zustand runtime without needing package
  local UI state.

The current `useEffect`-based previous-view refs can be retained for a behavior-neutral change.
Changing ref timing or selection restoration in the same patch would expand the risk without
helping this boundary.

## Test Plan

Add `packages/block-editor/src/editorView.test.ts`. Package-level tests are preferable to example
DOM tests because the contract is reference identity, not rendered output.

Use a deterministic fixture built from package APIs:

- `initialStateWithMeta` and `cachedState` for the starting state;
- `paragraphMeta` for block metadata;
- `insertText` and `splitBlock`, or lower-level block CRDT ops, for at least two visible blocks;
- `createBlockEditorRegistry(defaultBlockEditorPlugins)` for the registry;
- `singleRetainedSelectionSet` and `caret` for selections;
- `createAnnotation` and `setAnnotationBodyText` for annotation-body coverage;
- a deterministic command context whose timestamps increase monotonically.

Recommended tests:

### 1. Selection-only rebuild reuses the document layer

- Build a document view.
- Build an overlay for a caret in block A.
- Move the caret to block B without changing state.
- Rebuild the document view with the previous document view.
- Assert the whole document view is the same object.
- Assert the overlay changed and unchanged selection/decoration entries were reused where
  applicable.

### 2. Text edit reuses unchanged block entries

- Start with blocks A and B.
- Insert text into A and build the next document view with the previous one.
- Assert `blocksById.get(A)` changed.
- Assert `blocksById.get(B)` is the same object.
- Assert `orderedRootIds` and unchanged child-id arrays are the same objects.

### 3. Annotation-body edit is isolated

- Create two annotations with body blocks.
- Build the baseline document view.
- Edit only the first annotation's body text.
- Assert the first rendered annotation changed.
- Assert the second rendered annotation is the same object.
- Assert unrelated main-document block entries are the same objects.
- Assert root and child topology ids remain stable.

This should specifically be a body-text edit. Resolving, removing, or changing the reference
range intentionally changes marks on main-document blocks and is not the isolation case described
by Workstream 1.

### 4. Stable topology under non-structural updates

- Cover both a normal text edit and an annotation-body text edit.
- Assert `orderedRootIds` identity.
- Assert `childIdsByBlockId` map identity when all id arrays are unchanged.
- Assert representative child-id arrays by parent identity.

### 5. Structural changes invalidate only affected topology

This is useful additional coverage even though it is not explicitly required:

- Insert, move, or delete one block.
- Assert the root or affected parent's child-id array changes.
- Assert unrelated parents' child-id arrays remain identical.

The tests should use `toBe` for identity assertions, not only `toEqual`.

## Risks and Boundaries

### The split is not the rendering optimization

The controlled `BlockRichTextEditor` still owns local UI state and recursively renders rows. The
split alone does not prevent React from visiting every block. It creates the snapshot boundary
that later Zustand selectors need.

### Some overlay work is still document-wide

`selectedPopoverIdsForSelection` scans formatted blocks and popover runs. Selection decoration
builders may also do work beyond the finally affected block entries. Stable result identities
prevent subscriber fanout, but do not eliminate all derivation cost. Measure these separately
after row subscriptions exist; do not fold speculative indexing into Workstream 1.

### Document recomputation is still broad on state changes

A text edit still materializes formatted blocks, annotations, character ids, and topology before
reusing equal entries. That is consistent with the staged plan: Workstream 1 establishes stable
snapshots, while later profiling can justify op-aware invalidation.

### Registry identity is part of the cache key

`BlockRichTextEditor` already memoizes the registry from the plugin array. The future store must
also create or receive one stable registry per plugin configuration. Recreating a registry on
each store action would invalidate the entire document view.

### Do not generalize metadata types in this workstream

The current builder is intentionally tied to `DefaultBlockEditorMeta`. Making the view builder
generic would enlarge the public type surface and is unrelated to targeted rendering.

## Open Questions

### 1. Is `@umkehr/block-editor/editorView` supported public API?

The wildcard package export makes it reachable even though it is absent from `src/index.ts`.

Recommended answer: treat it as compatibility-sensitive for now, retain
`buildBlockEditorView`, and defer removal to Workstream 8.

-> don't worry about backwards compatibility. nothing has been published yet

### 2. Should source state and registry be public fields on `BlockDocumentView`?

The alternatives are another private `WeakMap` or passing state and registry separately to the
overlay builder, which permits mismatched inputs.

Recommended answer: expose them as readonly provenance fields. Document that row selectors must
select narrower derived data.

### 3. Should the compatibility view be flat or nested?

The current caller expects flat fields, while future store code benefits from explicit layers.

Recommended answer: make the new layer APIs canonical; keep the old builder's flat result only
for compatibility. Do not make the Zustand store own the flattened compatibility view.

### 4. Should identical overlay outputs return the previous overlay object?

Per-entry identity is sufficient for row selectors, but whole-overlay identity helps editor-level
selectors.

Recommended answer: yes, when the document view and every derived overlay field are unchanged.
Implement this as a final reuse check rather than storing raw overlay inputs.

### 5. Where should the example import the new builders in Workstream 2?

The package wildcard already supports the narrow subpath, while
`examples/block-rich-text/src/editorInternals.ts` does not currently re-export it.

Recommended answer: import from `@umkehr/block-editor/editorView` or add that narrow re-export to
`editorInternals.ts`. Avoid adding Zustand concerns to `@umkehr/block-editor`.

### 6. Does annotation identity need a more granular body-block map now?

The current document view exposes rendered annotations whose `bodyBlocks` are nested arrays.
Workstream 5 later calls for annotation slices by id and annotation body blocks on the normal row
path.

Recommended answer: no for Workstream 1. Preserve annotation entry identity now; introduce a
dedicated body-block-by-id slice only when annotation subscriptions are implemented.

### 7. Should builder tests use example document fixtures?

That would provide rich scenarios but create a package-to-example dependency in tests.

Recommended answer: no. Keep a small deterministic package-local fixture. Full fixture and render
fanout coverage belongs in the example tests.

## Suggested Implementation Order

1. Define `BlockDocumentView` and extract the existing state-derived block unchanged.
2. Replace the `WeakMap` source check with explicit document source references and exact previous
   document reuse.
3. Define `EditorOverlayView` and move the current selection/UI derivation unchanged.
4. Add final whole-overlay reuse when all output references are unchanged.
5. Update `BlockRichTextEditor` to memoize the two builders separately.
6. Add the compatibility combined builder if retained.
7. Add the focused identity tests above.
8. Run the package build, tests, and typecheck before starting Workstream 2.

## Verification

Use the repository's corrected Vitest invocation shape:

```sh
pnpm --filter @umkehr/block-editor build
pnpm --filter @umkehr/block-editor test
pnpm --filter @umkehr/block-editor typecheck
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text build
```

The example test and build are needed because `BlockRichTextEditor` is the integration point even
though the new identity assertions belong in package tests.
