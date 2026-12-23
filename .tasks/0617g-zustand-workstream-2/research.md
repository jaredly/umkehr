# Research: Put Derived Editor Views in the Zustand Store

Last updated: 2026-07-15.

## Scope

This document investigates Workstream 2 from
`.tasks/05ebj-zustand/further-work.md`: store the package-derived document and editor overlay
views in the example's vanilla Zustand store, preserve their reference identity across unrelated
updates, and expose equality-aware React selectors.

Workstream 1 is complete. `packages/block-editor/src/editorView.ts` now provides:

- `buildBlockDocumentView`, whose authoritative inputs are CRDT state and a plugin registry;
- `buildEditorOverlayView`, whose inputs are a document view, retained selection, and local editor
  UI state;
- whole-view and per-entry identity reuse through `previousView`.

Workstream 2 should use those builders rather than add another derivation or comparison layer in
the example. It is still an enabling workstream: storing the views will not reduce block render
fanout while `StoreBlockRichTextEditor` continues to pass a broad `replica` to the controlled
`BlockRichTextEditor`. Workstreams 3 and 4 are responsible for making rows consume the stored
slices.

## Conclusion

The document half is ready to move into the store with a small, contained change. The store can
derive `documentViews.left/right` whenever `runtime(...)` rebuilds `demo` and `displayDemo`, pass
the previous per-editor view to `buildBlockDocumentView`, and obtain the identity guarantees
needed by future row selectors.

The overlay half has an ownership constraint that should be made explicit before implementation.
`buildEditorOverlayView` cannot reproduce the live package overlay from
`displayDemo[editorId].selection` alone. It also needs package-local focus, drag, inline-mark, and
annotation-body state. Workstream 1 intentionally left those values inside
`BlockRichTextEditor`.

Recommended implementation boundary:

1. Add authoritative `documentViews.left/right` to `EditorStoreState` now.
2. Add store-owned selection overlay views only if they are explicitly named and documented as
   baseline/external overlays. They should not be presented as the exact live editor overlays.
3. Keep `BlockRichTextEditor`'s live overlay derivation in place until Workstream 3 externalizes or
   bridges the required local UI inputs.
4. Do not publish neutral/default overlay values as authoritative row data. In particular,
   `hasFocus: false` changes whether the primary selection decoration is rendered.
5. Extend `useEditorStore` with an equality-function overload using
   `useStoreWithEqualityFn` from `zustand/traditional`, and add `use-sync-external-store` as a
   direct example dependency. The installed Zustand package declares it as an optional peer, but
   it is not currently installed in this workspace.
6. Omit `viewVersions` initially. Reference identity already expresses whether a view or per-id
   slice changed, while counters introduce another value that selectors can accidentally depend
   on.

The main decision for this workstream is therefore not whether derived document views fit in the
store; they do. It is whether "overlayViews" means a baseline selection snapshot in Workstream 2
or the exact live package overlay, which requires pulling part of Workstream 3 forward.

## Current State

### Store runtime

`examples/block-rich-text/src/editorStore.ts` owns:

- canonical history-replayed `demo`;
- `displayDemo`, which overlays transient selection-only changes;
- `transientSelections`;
- undo state and the rest of the example shell state.

Its `runtime(history, transientSelections)` helper currently returns only `demo`, `displayDemo`,
and `undoStates`. Every operation that can change history, replica state, online queues, or
displayed selection goes through this helper:

- selection-only `runCommand`;
- state-changing `runCommand`;
- history cursor changes;
- online/offline changes and queue flushing;
- import, reset, and fixture replacement;
- undo and redo.

Unrelated UI operations such as recording a keystroke, adding an attachment, changing a user id,
or toggling Lamport-id colors do not call `runtime`. They should leave all derived view references
untouched.

`overlayTransientSelections` always creates a new outer `DemoState`, but it reuses each replica
whose selection was not replaced. Future selectors should select an editor-specific view or map
entry, not the containing `documentViews`/`overlayViews` record, because those records may be
new even when one side is unchanged.

### Connected editor

`examples/block-rich-text/src/StoreBlockRichTextEditor.tsx` currently selects the broad
`state.displayDemo[editorId]` replica and renders `BlockRichTextEditor`. The package component
then creates its own registry and independently builds both view layers.

Adding views to Zustand therefore has two transitional effects:

- it creates the stable subscription source needed by later store-connected rows;
- it temporarily duplicates package derivation because the compatibility editor still builds its
  own views.

Selection-only document derivation is cheap after Workstream 1 because both calls return their
previous document view for identical state and registry references. State-changing commands will
still materialize document data once in the store and once in the controlled package editor until
the store-connected render path consumes the stored view. This is acceptable as a short-lived
checkpoint, but Workstream 2 should not claim a performance improvement on its own.

### Workstream 1 identity contract

The package builder already has the reuse required here:

- identical state and registry references return the exact previous `BlockDocumentView`;
- text edits replace affected block and character-id entries while preserving unrelated entries;
- unchanged root and child topology arrays retain identity;
- annotation body edits preserve unrelated main-document blocks and annotations;
- equivalent overlay outputs can return the exact previous `EditorOverlayView`;
- changed overlays reuse unchanged selections and per-block decoration values.

The store should pass previous views through faithfully. It should not copy their maps, arrays, or
entries, and it does not need example-local deep equality helpers.

## Proposed Store Shape

Use per-editor records so later selectors have an obvious stable access path:

```ts
type EditorDocumentViews = Record<EditorId, BlockDocumentView>;
type EditorOverlayViews = Record<EditorId, EditorOverlayView>;

type EditorStoreState = {
    // Existing fields.
    documentViews: EditorDocumentViews;
    baselineOverlayViews?: EditorOverlayViews;
};
```

`baselineOverlayViews` is intentional terminology. If the implementation instead chooses the
name `overlayViews`, it should first externalize all overlay inputs listed below so the stored
value is authoritative.

Do not flatten view fields into the root store. Keeping the package view objects intact:

- preserves builder provenance (`documentView.state` and `.registry`);
- gives tests a direct identity contract;
- avoids duplicating the package's derived-view type surface;
- still permits narrow selectors such as
  `state.documentViews[editorId].blocksById.get(blockId)`.

No separate `viewVersions` fields are needed for React subscriptions. A version incremented on
every runtime pass would wake unchanged consumers; a version incremented only on view identity
changes merely duplicates `Object.is` on the view itself. If debugging later needs counters, keep
them behind test instrumentation rather than in production selector state.

## Runtime Derivation

Change the runtime helper so it can reuse the current store's views:

```ts
type PreviousRuntimeViews = Pick<
    EditorStoreState,
    'documentViews' | 'baselineOverlayViews'
>;

const runtime = (
    history: HistoryState,
    transientSelections: Partial<Record<EditorId, RetainedSelectionSet>>,
    previous?: PreviousRuntimeViews,
): RuntimeState => {
    const demo = replayDemo(history);
    const displayDemo = overlayTransientSelections(demo, transientSelections);
    const documentViews = mapEditorIds((editorId) =>
        buildBlockDocumentView({
            state: displayDemo[editorId].state,
            registry,
            previousView: previous?.documentViews[editorId],
        }),
    );
    // Derive baseline overlays here only if their limited semantics are accepted.
    return {demo, displayDemo, documentViews, /* ... */};
};
```

The actual implementation does not need a generic `mapEditorIds` helper for two entries unless
that matches local style; explicit `left` and `right` fields are clearer than a new abstraction.

Every `runtime(...)` call inside a Zustand setter should receive the current `state` as the
previous-view source. Initial store construction passes no previous views.

This yields the intended update behavior:

### Selection-only command

- `replayDemo(history)` returns the cached canonical demo.
- `displayDemo` replaces only the selected editor replica.
- Both replica state references remain unchanged.
- Both document builders return their exact previous views.
- The selected editor's baseline overlay changes.
- The other editor's baseline overlay returns its exact previous view.

### Online text edit

- The local and mirrored peer state references normally change.
- Both document views rebuild, reusing unaffected per-block and topology entries.
- Both selection overlays rebuild against their new document views.

### Offline text edit

- Only the local state changes; the peer document view remains the exact previous object.
- The local operation is queued as it is today.

### Queue flush, cursor move, import, reset, fixture load, undo, or redo

- The replayed replica state references determine which document views rebuild.
- Passing the previous per-editor views preserves entries where the replay result is structurally
  unchanged.
- Existing `historyResetSignal` behavior remains independent of view identity.

### Unrelated store update

- The runtime helper is not called.
- The root Zustand state changes, but view selectors remain silent under `Object.is` or their
  supplied equality function.

## Registry Ownership

`buildBlockDocumentView` treats registry identity as part of its provenance. A registry recreated
on every runtime call would defeat exact document reuse even when the CRDT state is unchanged.

Create the registry once per `createEditorStore()` invocation, before initial runtime derivation:

```ts
const registry = createBlockEditorRegistry(defaultBlockEditorPlugins);
```

Also derive registry constants once if baseline overlays are stored:

- active inline mark types from `activeInlineMarkTypesFromRegistry(registry)`;
- whether the registry has a floating destination renderer.

The controlled `BlockRichTextEditor` currently accepts a plugin list, not a registry, so it will
still create a second logically equivalent registry. That is safe during the compatibility phase
because the store and package views are not mixed. Before store-derived views are passed into
package rendering, Workstream 3 or 4 needs one registry authority. Likely options are:

- let `createEditorStore` accept the plugin list and expose its registry to a store-connected
  package shell; or
- add a package component/controller API that accepts a prebuilt registry.

The first option keeps plugin configuration at the example-store boundary. The second is more
reusable but broadens the package API. Sharing only `defaultBlockEditorPlugins` is not enough to
guarantee registry object identity.

## Overlay Ownership Constraint

The live package overlay depends on all of these values:

- `replica.selection`;
- `dragSelection`;
- `activeAnnotationBodySelection`;
- `floatingDestinationEnabled`;
- `pendingInlineMarks`;
- `activeInlineMarkTypes`;
- `hasFocus`;
- `isExtendingSelection`.

Only retained/displayed selection is currently in the example store. The two registry-derived
values are safe to compute once in the store. The remaining values are local `useState` values in
`BlockRichTextEditor` and change through pointer, focus, toolbar, and annotation-body workflows.

Using defaults for those inputs produces a useful baseline selection overlay for identity tests,
but it does not produce the exact UI overlay:

- `hasFocus: false` includes the primary selection decoration, while the focused editor normally
  suppresses it unless selection is extending or dragging;
- `dragSelection: null` omits the live drag range;
- `activeAnnotationBodySelection: null` makes toolbar/popover derivation follow the main editor
  selection while an annotation body may actually be active;
- empty pending marks can produce the wrong active toolbar marks at a caret.

There are three viable boundaries:

1. **Document views only in Workstream 2.** This is the smallest correct implementation but does
   not literally complete the `overlayViews` bullet in `further-work.md`.
2. **Document views plus explicitly baseline selection overlays.** This exercises overlay reuse
   and gives later work a stable selection-derived snapshot without claiming it is live UI state.
   This is the recommended staged boundary if Workstream 2 must include overlay objects.
3. **Externalize all overlay inputs now.** This produces authoritative store overlays, but it
   pulls package shell/controller work from Workstream 3 into this task and expands regression
   risk around focus, drag, toolbar, and annotation editing.

Avoid a fourth option where `BlockRichTextEditor` writes its computed overlay back to Zustand in
an effect. That creates a render-then-store-update cycle, risks a one-frame stale row snapshot,
and gives derivation two owners.

## Equality-Aware React Selectors

The current hook is:

```ts
export const useEditorStore = <Selected,>(selector: ...) => useStore(store, selector);
```

Zustand's basic `useStore` uses `Object.is`. That is already sufficient for selectors returning
one stable view, map, array, or per-id entry. It is not sufficient for the future ergonomic row
selector that returns a fresh object containing several stable fields.

Add an optional equality function:

```ts
export const useEditorStore = <Selected,>(
    selector: (state: EditorStoreState) => Selected,
    equalityFn?: (left: Selected, right: Selected) => boolean,
): Selected => {
    const store = useEditorStoreApi();
    return useStoreWithEqualityFn(store, selector, equalityFn);
};
```

Use `shallow` for small composite selector results and `Object.is` for view/map entries. Do not use
deep equality in React subscriptions; the builders are responsible for stabilizing nested
references.

`zustand/traditional` imports `use-sync-external-store/shim/with-selector` at runtime. Zustand
declares that package as an optional peer, and it is absent from the current installation, so the
example must add `use-sync-external-store` directly if this route is chosen. Relying on an
undeclared transitive installation would make the build fragile.

`subscribeWithSelector` is an alternative if the team prefers not to add the peer dependency, but
it mainly improves imperative subscriptions. A React hook with arbitrary equality still needs a
careful `useSyncExternalStore` selector cache. The standard `traditional` helper is less local
code and better matches the stated workstream direction.

## Selector Guidance

Selectors added during this workstream should return stable existing values:

```ts
const documentView = useEditorStore((state) => state.documentViews[editorId]);
const rootIds = useEditorStore((state) => state.documentViews[editorId].orderedRootIds);
const block = useEditorStore(
    (state) => state.documentViews[editorId].blocksById.get(blockId),
);
```

For a composite selector later:

```ts
const row = useEditorStore(
    (state) => ({
        block: state.documentViews[editorId].blocksById.get(blockId),
        childIds: state.documentViews[editorId].childIdsByBlockId.get(blockId),
        decorations: state.baselineOverlayViews?.[editorId].decorationsByBlock.get(blockId),
    }),
    shallow,
);
```

Do not select `state.documentViews` when only one editor is relevant, and do not spread a whole
view into a new object. Both patterns turn narrow identity reuse into unnecessary notifications.

## Tests

Add focused example-store tests rather than relying only on package builder tests. The package
tests prove builder reuse; the store tests need to prove that every relevant runtime path supplies
the correct previous view.

Recommended tests:

### 1. Initial alignment

- Create the store.
- Assert each document view's `state` is the corresponding `displayDemo` replica state.
- If baseline overlays are included, assert each overlay points to the corresponding document
  view and resolves the displayed retained selection.

### 2. Selection-only isolation

- Run a command with no ops and a changed retained selection on the left.
- Assert both document views retain exact identity.
- Assert the left baseline overlay changes.
- Assert the right baseline overlay retains exact identity.
- Assert an unaffected decoration entry retains identity where the fixture has multiple selected
  blocks.

### 3. Text-edit reuse

- Load or construct a document with at least two blocks.
- Edit one block.
- Assert the affected editor document view changes.
- Assert the edited block entry changes and an unrelated block entry is reused.
- When both replicas are online, assert the mirrored editor view also aligns with its updated
  state.

### 4. Offline peer isolation

- Put one editor offline and perform a local edit on the other side.
- Assert the unchanged peer document view retains exact identity.
- Bring the editor online and assert queue flush produces correctly aligned new views.

### 5. Non-runtime store updates

- Change user id, rainbow mode, or key perf samples.
- Assert all document and baseline overlay references are unchanged.

### 6. Equality hook

- Render a small probe using a composite selector plus `shallow`.
- Update unrelated store state.
- Assert the probe does not rerender.

After the store tests, run the existing package view tests and focused example app suite. The app
suite is important because runtime derivation touches every history/import/reset/selection path
even though the controlled rendering path remains unchanged.

Suggested verification commands:

```sh
pnpm --filter @umkehr/block-editor exec vitest run src/editorView.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/editorStore.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text build
pnpm --filter @umkehr/block-editor typecheck
```

Keep the corrected Vitest invocation shape: there is no extra `--` between `vitest` and `run`.

## Expected File Changes

The narrow implementation should touch:

- `examples/block-rich-text/src/editorStore.ts` for registry setup, stored views, runtime reuse,
  and the equality-aware hook;
- `examples/block-rich-text/package.json` and `pnpm-lock.yaml` if using
  `zustand/traditional`;
- a new `examples/block-rich-text/src/editorStore.test.ts` for runtime identity coverage;
- possibly `examples/block-rich-text/src/editorInternals.ts` only if the example wants to
  re-export the package view builder/types instead of importing the package subpath directly.

It should not require changes to `packages/block-editor/src/editorView.ts`; Workstream 1 already
provides the necessary API and tests. It also should not move block rendering or package-local UI
state yet unless the decision is to make store overlays authoritative now.

## Risks and Non-Goals

- **No immediate render-fanout reduction.** The connected editor still subscribes to a full
  replica and the package still recursively renders rows.
- **Temporary duplicate derivation.** State changes build document views in the store and again
  in the controlled editor until the store-connected shell uses them.
- **Baseline overlays are not live overlays.** They must not be consumed as exact row decoration
  data until focus/drag/local inputs have one owner.
- **Annotation body lookup remains incomplete for row rendering.** `BlockDocumentView.blocksById`
  currently indexes visible main-document blocks, while annotation body blocks remain available
  through `blocksWithAnnotationBodies` and related annotation data. Workstream 5 owns the
  annotation-by-id/body-row refinement.
- **Attachments are outside the derived view.** Future image-row selectors must combine the
  stable block entry with the relevant attachment entry using shallow equality.
- **Store versions do not solve selector design.** Adding counters would not compensate for fresh
  object selector results.

This workstream should not memoize React rows, change command callback ownership, move poll/slide
UI maps, refactor annotation rendering, or revive the many-block timing test. Those changes depend
on the stored view boundary and belong to later workstreams.

## Open Questions

1. **What does Workstream 2 require `overlayViews` to mean?** Is a clearly named baseline
   selection overlay acceptable, or must the stored overlay exactly match package-local focus,
   drag, pending-mark, and annotation-body state? Exact matching pulls part of Workstream 3 into
   this task.
    - use your judgement. baseline overlay sounds fine
2. **Where should the authoritative plugin registry live?** The store needs one stable registry
   now. Before rows consume store views, should the package shell accept that prebuilt registry,
   or should a store-connected package API own registry construction from the plugin list?
    - let's have the shell accept a prebuilt registry
3. **Should `createEditorStore` accept plugins now?** The example currently always uses
   `defaultBlockEditorPlugins`. Adding an options argument now prevents future store/package
   registry divergence for custom plugin tests, but it is not required for current UI behavior.
    - yeah it should
4. **Is adding `use-sync-external-store` acceptable?** It is required by
   `zustand/traditional` at runtime and is not installed today. If avoiding the dependency is a
   priority, the selector-hook strategy needs a deliberate alternative rather than importing
   `traditional` and hoping the optional peer is present.
    - let's add it
5. **Should the transient compatibility duplication be accepted?** State-changing actions will
   derive package document views in both Zustand and `BlockRichTextEditor`. Removing that
   duplication cleanly requires a shared registry/view input API and may be better handled as the
   first step of Workstream 3.
    - go ahead and list it as a clear 'deferred task'

## Recommended Implementation Order

1. Decide baseline versus authoritative store overlay semantics.
2. Create one stable registry per editor store and precompute its overlay constants.
3. Add document view fields and previous-view-aware runtime derivation.
4. Add baseline overlay fields only under the agreed semantics.
5. Add the equality-aware store hook and its direct runtime dependency.
6. Add store identity tests for selection-only, text edit, offline peer, and unrelated updates.
7. Run focused package/example tests and the example build.
8. Record the controlled-editor duplicate derivation as a Workstream 3 handoff rather than
   obscuring it with a package API change in this workstream.
