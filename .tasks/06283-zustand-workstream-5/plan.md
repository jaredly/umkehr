# Plan: Finish Annotation Subscriptions

Last updated: 2026-07-16.

## Goal

Move the built-in annotation sidebar, footnotes, floating popovers, and annotation body editors
onto the connected external-store rendering path established in Workstream 4.

## Phase Status

- Phase 1: complete
- Phase 2: complete
- Phase 3: complete
- Phase 4: complete
- Phase 5: complete
- Phase 6: complete
- Phase 7: complete

At completion:

- annotation destination roots subscribe to stable ordered annotation-id snapshots;
- sidebar cards, footnote items, and floating popovers subscribe by annotation id;
- annotation body editors subscribe by body block id through the connected block store;
- editing one sidebar body does not rerender unrelated main-document editable surfaces;
- editing one annotation body does not rerender unrelated annotation body surfaces;
- annotation body rendering no longer calls `materializeFormattedBlocks` or
  `orderedCharIdsForBlock` in React;
- body rows receive only projected inline annotation and block-link dependencies;
- event handlers that need current CRDT state read it through stable late-bound services;
- the controlled editor and custom destination renderers retain the existing compatibility path;
- existing annotation focus, selection, clipboard, nested-popover, footnote, and split/delete
  behavior remains intact.

## Scope Decisions

- Keep Zustand in `examples/block-rich-text`; do not add it to `@umkehr/block-editor`.
- Extend the existing store-agnostic `BlockEditorConnectedStore` instead of creating a second host
  integration.
- Keep the generic `BlockEditorDestinationRenderer` contract and controlled broad rendering path
  working.
- Optimize the built-in annotation renderer first. Do not design a new public connected rendering
  API for arbitrary destination plugins in this workstream.
- Add annotation body blocks to the connected block snapshot map and reuse the existing
  `useSyncExternalStore` block subscription hook.
- Use a discriminated block snapshot so document-only row fields are not represented by ambiguous
  placeholders on annotation bodies.
- Keep `RenderedAnnotation` unchanged for compatibility consumers. Build connected annotation
  metadata separately so body content does not invalidate card and destination shells.
- Keep detailed annotation body selection state local to `AnnotationBodyBlock`.
- Keep sidebar, focus-request, gutter, and active-popover UI state package-local. Start with stable
  memo props/snapshots; add a package-local external store only if instrumentation proves it is
  needed.
- Change connected annotation actions to operate by annotation id and resolve the latest
  annotation internally.
- Pass annotation ownership consistently to sidebar, footnote, and floating body editors.
- Use a sidebar annotation for the required zero-main-row body-edit fanout test. Popover body edits
  may legitimately invalidate rows that display that popover's text.
- Do not convert table or column/card topology, revive the general skipped timing test, or remove
  the controlled compatibility path here.

## Target Package Contracts

Names may be adjusted to fit the code, but preserve these ownership and identity boundaries.

### Annotation root snapshot

Add a cached presentation topology snapshot:

```ts
export type BlockEditorAnnotationRootSnapshot = {
    sidebarIds: readonly string[];
    footnoteIds: readonly string[];
};
```

Requirements:

- arrays are ordered exactly as the current destination output;
- unchanged id sequences reuse their prior array references;
- a body text/mark edit preserves the root snapshot;
- adding, resolving, or reordering an annotation changes only the affected presentation array;
- floating ids are not stored here because active popovers are package-local UI state.

### Annotation metadata snapshot

Add a body-content-free per-annotation snapshot:

```ts
export type BlockEditorAnnotationSnapshot = {
    id: string;
    presentation: AnnotationPresentation;
    referenceText: string;
    bodyBlockIds: readonly string[];
};
```

Requirements:

- a body text or inline-mark edit preserves this object when metadata/topology is unchanged;
- a reference-text or presentation change replaces only the affected annotation snapshot;
- splitting/removing a body replaces only the owning annotation snapshot and body-id array;
- the representative CRDT mark and full `RenderedAnnotation` are excluded;
- resolve/focus actions look up current annotation data by id through late-bound services.

### Discriminated block snapshots

Refactor the connected block snapshot type into shared editable data plus document/body variants:

```ts
type BlockEditorEditableSnapshot = {
    block: RichFormattedBlock;
    charIdsByOffset: readonly string[];
    blockLength: number;
    popoverTextById: ReadonlyMap<string, string>;
    footnoteNumberById: ReadonlyMap<string, number>;
    visibleBlockIdSet: ReadonlySet<string>;
    // Editor-wide debug flag copied into each snapshot as an intentional broad invalidator.
    rainbowLamportIds: boolean;
};

export type BlockEditorDocumentBlockSnapshot = BlockEditorEditableSnapshot & {
    kind: 'document';
    // Existing child, neighbor, selection, decoration, attachment,
    // per-block UI, layout, and compatibility fields.
};

export type BlockEditorAnnotationBodySnapshot = BlockEditorEditableSnapshot & {
    kind: 'annotation-body';
    annotationId: string;
};

export type BlockEditorBlockSnapshot =
    | BlockEditorDocumentBlockSnapshot
    | BlockEditorAnnotationBodySnapshot;
```

Requirements:

- main document snapshots retain existing Workstream 4 behavior and identity;
- toggling `rainbowLamportIds` intentionally replaces every editable snapshot and rerenders all
  document and annotation body rows; it is not a per-block setting;
- body snapshots are built from `blocksWithAnnotationBodies`, `charIdsByBlock`, and owner ids;
- body blocks never enter document root/child topology, drag/drop, positioned layout, or main
  previous/next navigation;
- `ConnectedBlockNode` accepts only `kind: 'document'` snapshots;
- `ConnectedAnnotationBodyBlock` accepts only `kind: 'annotation-body'` snapshots;
- body snapshots project only inline popover ids, footnote ids, and visible block-link targets
  referenced by that body;
- body deletion returns `null` consistently from the snapshot getter.

### Connected store extension

Extend the adapter with cached annotation getters:

```ts
export type BlockEditorConnectedStore = {
    subscribe(listener: () => void): () => void;
    getRootSnapshot(): BlockEditorRootSnapshot;
    getBlockSnapshot(blockId: string): BlockEditorBlockSnapshot | null;
    getAnnotationRootSnapshot(): BlockEditorAnnotationRootSnapshot;
    getAnnotationSnapshot(annotationId: string): BlockEditorAnnotationSnapshot | null;
};
```

Add package hooks using `useSyncExternalStore` for the two new getters. Snapshot getters must
return exact previous objects on unrelated store notifications.

### Stable connected annotation runtime

Provide the built-in annotation renderer a stable connected runtime containing:

- the connected store adapter;
- a `current()` getter for the latest annotation render services;
- stable id-based focus, resolve, body-command, clipboard/read, and popover actions;
- current registry/config getters where body rendering needs them.

The runtime object must not change for ordinary document, selection, or annotation body updates.
Do not pass the changing `BlockEditorAnnotationRenderServices` object as a prop to memoized
connected components.

The exact exposure mechanism may be an optional getter on annotation render services or a small
internal provider exported by the built-in annotation renderer. Avoid a circular import between
`BlockRichTextEditor.tsx` and the plugin module.

## Phase 1: Derive Connected Annotation Snapshots

### Add annotation topology and metadata derivation

In `packages/block-editor/src/connectedEditorView.ts`:

- derive ordered sidebar and footnote ids from `documentView.annotations`;
- reuse presentation arrays and the root snapshot when id order is unchanged;
- derive annotation metadata snapshots by id;
- derive identity-reused body block id arrays separately from body contents;
- add annotation snapshots to `BlockEditorConnectedView`;
- add equality/reuse helpers only where existing generic helpers are insufficient.

Do not derive connected metadata from newly allocated filtered arrays during React render.

### Add body ownership and body block snapshots

- Build an annotation owner id map from each annotation's body block ids.
- Iterate `blocksWithAnnotationBodies` for editable snapshot inputs.
- Continue deriving root topology, document child ids, document neighbors, drag compatibility, and
  layout only from main `blocks`.
- Create `kind: 'document'` snapshots for main blocks and `kind: 'annotation-body'` snapshots for
  owned body blocks.
- Reuse existing annotation/link projection helpers for body runs.
- Preserve the current empty-map/set singleton behavior.
- Ensure nested annotations inside body blocks project their inline dependencies correctly.

### Refactor existing consumers for the discriminated type

- Narrow document snapshots in `ConnectedBlockNode` before reading document-only fields.
- Keep connected plugin render services document-only.
- Keep drag-store subscriptions and compatibility structural renderer behavior unchanged.
- Treat an annotation-body snapshot reaching `ConnectedBlockNode` as an invalid call and render
  nothing or fail clearly in development/tests.

### Package tests

Extend `connectedEditorView.test.ts` to prove:

- sidebar body edits preserve annotation root and owner metadata snapshots;
- only the edited body block snapshot changes;
- unrelated annotation metadata and sibling body snapshots retain identity;
- main document snapshots remain stable for a sidebar body edit;
- splitting a body changes only its owner topology and affected body snapshots;
- resolving an annotation removes its metadata and body snapshots;
- nested popover text changes invalidate only referencing document/body snapshots;
- footnote body text edits preserve numbering-dependent snapshots;
- footnote insertion/removal invalidates only rows whose displayed number changes;
- existing selection, text edit, topology, attachment, rainbow, and compatibility tests still pass.

### Phase verification

- Focused connected/editor view tests pass.
- Package typecheck passes.
- No React annotation rendering path changes yet.

## Phase 2: Cache And Expose Annotation Snapshots In The Example Store

### Extend the example adapter

`editorStore.ts` already stores `connectedRenderViews.left/right`. Once the connected view includes
annotation data, keep using the existing rebuild paths and previous-view reuse.

In `StoreBlockRichTextEditor.tsx`:

- add stable `getAnnotationRootSnapshot` and `getAnnotationSnapshot` methods;
- keep the adapter object memoized only by store and editor id;
- read the latest connected view at getter invocation time;
- do not add new broad React selectors for annotation maps.

### Audit store rebuild paths

Confirm connected annotation snapshots rebuild or reuse correctly after:

- local and mirrored document commands;
- annotation creation and resolution;
- body text/mark edits and body splitting/deletion;
- fixture replacement, history replay/cursor movement, reset, and import;
- selection-only and active-body-selection overlay changes;
- unrelated key-performance, user-id, status, and online-state changes.

The existing centralized connected-view construction should remain the only derivation path. Do
not create a separately updated annotation cache that can drift from `documentViews`.

### Store tests

Extend `editorStore.test.ts` to assert:

- annotation root and unrelated metadata getter identities survive selection-only changes;
- a local sidebar body edit changes only its body snapshot;
- mirrored body edits update the corresponding body snapshot in both editors;
- unrelated Zustand notifications preserve all annotation getter results;
- split and resolve operations update topology and deletion results correctly;
- adapter objects and methods remain stable.

### Phase verification

- Focused package snapshot tests pass.
- Focused editor store tests pass.
- Package build and example typecheck pass so package subpath types are current.

## Phase 3: Establish Stable Connected Annotation Services

### Late-bind the current compatibility services

In `BlockRichTextEditor.tsx`:

- keep a ref to the latest `BlockEditorAnnotationRenderServices`;
- construct one stable connected annotation runtime per connected store;
- expose that runtime to the built-in annotation destination renderer;
- keep the current broad service object for controlled and custom compatibility rendering;
- ensure connected runtime getters read the latest state, document view, registry, focus request,
  gutter positions, sidebar state, and popover controller state.

### Convert actions to id-based late binding

Add or adapt stable actions for:

- open/close sidebar;
- focus annotation by id;
- resolve annotation by id;
- find the preferred body block by annotation id;
- request/acknowledge body focus;
- record body activity with owner id;
- run body commands against the latest replica;
- dispatch toolbar commands;
- show/hide/pin/close popovers.

Compatibility helpers may continue accepting `RenderedAnnotation`, but connected components must
not retain those objects in callbacks.

### Remove stale-state event dependencies

Identify every `AnnotationBodyBlock` callback that uses its `state` prop directly. At minimum:

- copy serialization;
- cut serialization;
- registry/clipboard plan reads;
- any focus or inline-render path that can execute after unrelated store updates.

Move state-sensitive reads behind the stable runtime or add a `currentState()` getter. Mutation
callbacks should continue using `runBodyCommand`, which already supplies current state.

Do not add `CachedState` to connected body snapshot equality.

### Tests

- Add a focused stable-runtime identity test or extend controller instrumentation.
- Verify a body callback invoked after an unrelated document edit reads current state.
- Verify focus/resolve by id uses the latest annotation after mirrored updates.

### Phase verification

- Package typecheck passes.
- Existing controlled annotation tests still pass before destination conversion.

## Phase 4: Convert Sidebar And Footnotes

### Connected destination roots

In `plugins/annotationRenderer.tsx`:

- retain existing compatibility components for contexts without a connected runtime;
- add a memoized connected sidebar root subscribed to `sidebarIds`;
- add a memoized connected footnote root subscribed to `footnoteIds`;
- pass only stable store/runtime references and primitive ids to child components;
- preserve current DOM classes, ARIA labels, empty state, toggle button, list ordering, and footer
  placement.

### Sidebar cards and gutter dots

- Add a card component subscribed by annotation id.
- Render the header from `referenceText` and body children from `bodyBlockIds`.
- Resolve and focus using id-based stable actions.
- Preserve last-edited-body focus selection.
- Keep gutter position lookup per annotation id.
- Ensure a gutter-position change does not rerender unrelated open cards.
- Ensure body content changes do not rerender card headers or sibling card shells.

### Footnote items

- Add an item component subscribed by annotation id.
- Render body children from `bodyBlockIds`.
- Preserve current reference-text fallback when no body exists or body display requires it.
- Preserve footnote order and existing `<ol>/<li>` semantics.
- Do not subscribe every footnote item to the complete numbering or annotation map.

### Tests

- Sidebar open/collapse and gutter focus tests pass.
- Comment resolve and most-recently-edited-body focus tests pass.
- Footnote ordering, fallback, and body splitting tests pass.
- Snapshot/instrumentation tests prove editing one body does not revisit sibling body surfaces.

### Phase verification

- Focused sidebar and footnote `App.test.tsx` cases pass.
- Controlled rendering without a connected store remains covered.

## Phase 5: Convert Annotation Body Rows

### Add the subscribed body container

- Add `ConnectedAnnotationBodyBlock` taking only stable runtime/store, `blockId`, and any primitive
  fallback value.
- Subscribe through `useConnectedBlockSnapshot` and require `kind: 'annotation-body'`.
- Keep the existing `AnnotationBodyBlock` implementation as the body editor primitive or split it
  into a compatibility wrapper plus a snapshot-driven inner component.
- Key body components only by body block id so local selection/popover state survives parent
  rerenders.

### Replace render-time derivation

For the connected body path, source these values from the snapshot:

- formatted block and runs;
- char ids by offset;
- projected visible block ids;
- projected popover text;
- projected footnote numbers;
- rainbow-id mode;
- annotation owner id.

Remove connected-path calls to:

- `materializeFormattedBlocks`;
- `annotationVirtualParents` for visible-id materialization;
- `orderedCharIdsForBlock`;
- complete popover/footnote map getters.

Keep local body editor state and refs for:

- current selection;
- pending caret/range restoration;
- link/code popovers and hover timers;
- pending/retained code marks.

### Preserve body command behavior

Verify connected body handlers still support:

- insert, delete backward/forward, and body removal semantics;
- Enter splitting and focus transfer;
- copy/cut/paste and rich clipboard payloads;
- markdown shortcuts;
- bold, italic, strikethrough, code, and link commands;
- nested annotation creation;
- inline popover and footnote rendering;
- current toolbar command availability;
- local and mirrored updates.

### Tests

- Add a two-comment test proving one body edit does not render the other body surface.
- Add a stale-state clipboard regression test after an unrelated main document update.
- Retain split/delete focus restoration tests.
- Retain nested annotation and body inline-footnote tests.
- Retain the existing large comment paste timing test.

### Phase verification

- Focused annotation-body behavior tests pass.
- No connected annotation body performs whole-document materialization in React.
- Package and example typechecks pass.

## Phase 6: Convert Floating Annotation Popovers

### Subscribe floating shells by id

- Keep active popover ordering and geometry in `useAnnotationPopoverController`.
- Render a memoized floating destination root from stable active-popover snapshots.
- Pass each item only its annotation id and position snapshot.
- Subscribe each floating item to annotation metadata by id.
- Render its body ids through `ConnectedAnnotationBodyBlock`.
- Preserve `data-popover-id`, dialog semantics, position styles, and nesting order.

### Bound package-local UI fanout

- Confirm `activePopovers` and position entries retain identity when unchanged.
- Pass focus request, hover transition, and focus-pin actions through the stable runtime.
- Ensure updating one active position does not rerender unrelated popover bodies.
- If stable memo props are insufficient, add a package-local external store with active-popover and
  focus-request snapshots by id. Do not move geometry into the example Zustand store.

### Behavior tests

Run focused cases for:

- hover open/close delays and pointer transitions;
- focus pinning and blur behavior;
- nested parent/child popovers;
- overlapping popovers and stable order;
- outside click closure;
- editor focus switching;
- deepest-first Escape closure;
- body splitting and editing inside floating popovers.

### Phase verification

- Focused popover tests pass.
- Editing one popover body rerenders only that body plus rows that reference its displayed text.

## Phase 7: Fanout Assertions, Compatibility, And Cleanup

### Required main-document fanout test

Add an `App.test.tsx` test using `setBlockEditorRenderInstrumentationForTests`:

1. Create or load many main rows.
2. Create and open a sidebar annotation body.
3. Record the set of main document block ids.
4. Clear render instrumentation events.
5. Type into the annotation body.
6. Wait for the body update and mirrored state propagation.
7. Assert no `editable-block` or `editable-surface` event uses a main document block id.
8. Assert the edited body surface rendered within a small explicit bound.

Filter events by known main block ids because annotation bodies intentionally use the same
editable-surface instrumentation.

### Additional identity/fanout coverage

- Assert an unrelated visible annotation body does not rerender.
- Assert sidebar body edits do not invalidate annotation root or card metadata snapshots.
- Assert popover body edits invalidate only inline rows referencing that popover.
- Assert controlled editor annotations still render without a connected store.
- Re-run the Workstream 4 flat and nested document fanout tests.

### Cleanup

- Remove connected-path broad state and annotation object props.
- Remove obsolete annotation body materialization imports and getters.
- Keep compatibility helpers clearly named and isolated.
- Avoid unrelated refactors in generic destination rendering.
- Update `implementation-log.md` with concise phase outcomes, issues, and verification results.
- Update plan phase statuses incrementally during implementation.

## Verification Checklist

Run focused checks after each phase, then the full matrix at completion:

```sh
pnpm --filter @umkehr/block-editor exec vitest run src/connectedEditorView.test.ts src/editorView.test.ts
pnpm --filter @umkehr/block-editor build
pnpm --filter @umkehr/block-editor test
pnpm --filter @umkehr/block-editor typecheck
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/editorStore.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/typingPerf.test.ts
pnpm --filter @umkehr/example-block-rich-text build
pnpm run typecheck:examples
```

Use `exec vitest run ...`; do not insert an extra `--` before `run` or the file filters may be
ignored.

Manual smoke checks:

- create, edit, split, and resolve a sidebar comment;
- collapse the sidebar and reopen through a gutter dot;
- create and edit footnotes and confirm numbering/order;
- create, hover, focus, nest, and close popovers;
- edit nested annotation bodies;
- use copy/cut/paste and inline formatting in each presentation;
- switch between editors during body editing;
- verify caret/range restoration after local and mirrored changes.

## Definition Of Done

- Connected annotation root, metadata, and body snapshots are cached with explicit identity tests.
- Sidebar cards, footnote items, floating popovers, and bodies subscribe by id.
- Connected body rows use derived snapshot data and perform no render-time whole-document
  materialization.
- State-sensitive body event handlers read current state through stable late-bound services.
- A sidebar body edit causes zero main-document editable-surface renders.
- Editing one body does not render unrelated body surfaces.
- Popover and footnote dependency fanout is documented and bounded to referencing rows.
- Existing annotation behavior and Workstream 4 fanout tests pass.
- The controlled compatibility path remains functional.
- Package build, tests, typecheck, example build, and example typechecks pass.
