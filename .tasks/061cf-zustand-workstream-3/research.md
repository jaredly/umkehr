# Research: Stabilize the Editor Shell and Command Callbacks

Last updated: 2026-07-15.

## Scope

This document investigates Workstream 3 from
`.tasks/05ebj-zustand/further-work.md`: make the block editor's command and local-UI boundary stable
enough that Workstream 4 can add real per-block Zustand subscriptions without rows retaining stale
closures or being invalidated by one changing editor-wide context object.

Workstreams 1 and 2 are complete. The package now has separate document and overlay builders, and
the example store owns stable `documentViews` plus explicitly baseline `baselineOverlayViews`.
The remaining compatibility path still selects a broad replica and renders the package-controlled
`BlockRichTextEditor`, which independently derives its live document and overlay views.

This is still enabling work. Stabilizing callbacks alone will not reduce render fanout while every
`BlockNode` receives a new `RenderBlockContext`. Workstream 3 should establish the ownership and
identity contracts that Workstream 4 consumes; Workstream 4 remains responsible for the first
meaningful row-render reduction.

## Conclusion

The current editor cannot be made row-memo-safe by adding `memo` or more `useCallback` calls. The
large `RenderBlockContext` is freshly constructed in JSX on every shell render, includes broad
document and overlay data, and contains fresh wrapper lambdas. Many callbacks already wrapped in
`useCallback` also change whenever `replica.state`, selection-related local state, pending marks,
or per-block UI maps change.

Recommended Workstream 3 boundary:

1. Introduce a small package-local `useEvent`-style helper that returns a permanently stable
   function and invokes the latest implementation stored in a ref.
2. Extract an `EditorController` containing commands, selection movement, focus/DOM restoration,
   clipboard entry points, popover entry points, row registration, and per-block UI mutations.
   Create the controller once per editor instance and keep its object and method identities stable.
3. Make controller methods read current package-local values through refs and current replica
   state through the existing `onCommand(current => ...)` boundary. Remove direct render-time
   `replica` captures from row-facing command paths, including the table-arrow preview paths.
4. Replace the row-facing mega-context with two explicit categories:
   - changing render data, which Workstream 4 will obtain from Zustand selectors by id;
   - the stable controller, which may be passed through a stable React context because its value
     never changes.
5. Move authoritative live overlay inputs into a subscription-friendly host state before any row
   consumes stored overlay decorations. In the example-connected path, the existing Zustand store
   is the natural owner. Keep a local adapter for the controlled public editor.
6. Move poll, slide-deck, and orphan-slide maps behind the same host-state interface. Their getters
   must return stable stored values rather than allocating a new object during each read.
7. Keep DOM restoration refs, selection-suppression refs, vertical caret intent, focus targets,
   upload snapshots, gesture refs, and hover timers local. They are imperative instance state and
   do not need React subscriptions.
8. Keep block drag ownership local for this workstream, but expose its actions through the stable
   controller and isolate its changing status. Workstream 4 can subscribe rows to per-id drag
   status after the row selector exists.

The main architectural decision is how the package-controlled fallback and the example's Zustand
host share the same editor shell. The conservative design is an internal host-state adapter:
`BlockRichTextEditor` creates a local adapter, while `StoreBlockRichTextEditor` supplies a Zustand
adapter. This avoids adding Zustand to `@umkehr/block-editor`, avoids duplicating editor behavior,
and keeps the public controlled API working.

## Current State

### The connected example is stable only at its outer callback boundary

`examples/block-rich-text/src/StoreBlockRichTextEditor.tsx` already does the right thing for the
callbacks it owns. Its handlers capture only `editorId` and the stable vanilla store API, then call
`store.getState()` at invocation time:

```ts
const runCommand = useCallback(
    (command) => store.getState().runCommand(editorId, command),
    [editorId, store],
);
```

Those callback identities do not change when the replica changes. However, the component still
subscribes to and passes the entire `displayDemo[editorId]` replica. Every state or selection
change rerenders `BlockRichTextEditor`.

The store now also owns:

- one stable registry per store;
- `documentViews.left/right`;
- `baselineOverlayViews.left/right`;
- equality-aware React subscriptions through `useStoreWithEqualityFn`.

The baseline overlays intentionally use neutral package-local UI inputs. They are not correct live
row data while focus, drag selection, pending marks, selection extension, or annotation-body
editing is active.

### The package editor still has two derivation owners

`BlockRichTextEditor` rebuilds its own document view from `replica.state` and its own live overlay
from package-local state. The store builds the same document view separately and a baseline
overlay separately.

This duplication is acceptable only as a transition. The connected row path must use the store's
document view, and it must not use `baselineOverlayViews` as if they were the live overlay. Either
the live overlay inputs move to Zustand or rows need a second subscription-capable local store.
Writing the package-computed overlay back to Zustand in an effect is not recommended because it
would make rows one render behind and create a second update after every package render.

### `RenderBlockContext` is the direct memoization blocker

`RenderBlockContext` currently contains approximately four categories in one object:

- broad render data: all blocks, full CRDT state, full char-id/decorations/annotation maps,
  visible ids, list numbers, attachment store, selection, and registry;
- global or semi-global UI state: drag sets and targets, rainbow ids, layout eligibility, and
  whether multiple selections exist;
- per-block UI accessors: poll mode, slide-deck UI, and orphan-slide mode;
- more than thirty command, DOM, clipboard, navigation, popover, drag, and instrumentation
  callbacks.

The object is created inline in the call to `renderRootBlockNodes`. Even if every field were stable,
the object itself would not be. It also contains fresh functions for link opening, inline mark
availability checks, and code toggling. `BlockNode` receives both a full `RenderTreeNode` object and
this context, so a future `memo(BlockNode)` would fail its shallow comparison on every shell
render.

`pluginBlockRenderContext(context)` creates another fresh service object for every plugin-rendered
node. Many service methods close over the same broad context, and plugin child rendering recurses
with node objects. The public plugin service shape can remain compatible, but its implementation
eventually needs stable controller methods and id-based render helpers.

### Existing `useCallback` does not provide stable row actions

Several important dependency chains begin with changing render state:

- `focusBlockSelectionTarget` depends on `replica.state`.
- `submitCommand` depends on `slideDeckUiByBlockId` and `focusBlockSelectionTarget`.
- `runEditCommand` depends on `submitCommand`.
- registry commands, navigation methods, clipboard methods, drag handlers, and many plugin
  services depend transitively on `runEditCommand` or `submitCommand`.
- table arrow handlers depend on the entire `replica` object because they perform a synchronous
  preview before dispatch.
- slide-deck getters depend on both `replica.state` and the complete slide UI map.
- poll getters and orphan-slide getters depend on their complete maps.

The result is widespread callback identity churn from a selection-only update, a document edit,
or a one-block UI-mode change. Adding more dependency arrays would preserve the stale-closure
problem rather than solve it.

### Some local state is already correctly local

The following values are imperative editor-instance details and can remain refs/local state:

- root/editor DOM refs;
- pending caret, range, and block-selection restore refs;
- selection suppression flags;
- vertical caret x intent;
- pending mouse/pointer gestures;
- pending image-upload selection;
- link/code hover timers;
- next selection/comment focus ids;
- editable-surface refs and local math/menu state inside individual components.

They become a row fanout problem only when their changing values or callbacks are placed in a
changing shared value. Stable controller methods can access these refs without making rows
subscribe to them.

## Recommended Architecture

### 1. A stable event helper

Use a small package-local helper rather than React's `useEffectEvent`. The controller methods are
called from event handlers and child components, not only from effects, and the package supports
React 18+.

Conceptually:

```ts
function useEvent<Args extends unknown[], Result>(
    handler: (...args: Args) => Result,
): (...args: Args) => Result {
    const handlerRef = useRef(handler);
    handlerRef.current = handler;
    return useCallback((...args: Args) => handlerRef.current(...args), []);
}
```

The exact generic implementation should preserve `this` only if a caller needs it; current
handlers do not. Updating the ref during render matches the repository's existing `useLatest`
helper, but copying `useLatest` into the package is preferable to adding a new
`@umkehr/react-core` dependency solely for this utility.

Use this helper at the row-facing boundary. It is not necessary to rewrite every toolbar-only or
popover-draft callback immediately.

### 2. Separate controller actions from render snapshots

Define a package type along these lines:

```ts
type BlockEditorController = {
    commands: {
        run(command: BlockEditorAnyCommand): void;
        edit(command: EditCommand): void;
        blockControl(command: BlockControlCommand, options?: SubmitCommandOptions): void;
        undo(): void;
        redo(): void;
    };
    selection: {
        focus(selection?: EditorSelection | null): void;
        moveHorizontally(selection: EditorSelection): void;
        moveVertically(source: HTMLElement, targetBlockId: string): void;
        // Existing table and multi-selection movement methods.
    };
    clipboard: {
        copy(event: ClipboardEvent<HTMLElement>): void;
        cut(event: ClipboardEvent<HTMLElement>): void;
        paste(event: ClipboardEvent<HTMLElement>): void;
    };
    dragDrop: {
        registerRow(blockId: string, element: HTMLElement | null): void;
        startFromHandle(blockId: string, event: PointerEvent<HTMLElement>): void;
        setCellDropTarget(target: DropTarget | null): void;
    };
    popovers: {
        // Existing stable enter/leave/open methods.
    };
    blockUi: {
        setPollMode(blockId: string, mode: PollEditorMode): void;
        updateSlideDeck(blockId: string, update: SlideDeckUpdate): void;
        setOrphanSlideMode(blockId: string, mode: OrphanSlideDisplayMode): void;
    };
};
```

The controller should contain actions only. It should not expose changing `state`, selection,
decorations, maps, active popovers, or drag status as fields. Read methods such as
`currentSelection()` are acceptable only when they consult the latest host snapshot at call time;
they must not be used as a substitute for React subscriptions during render.

Create the nested service objects once with `useMemo([])` or create one top-level object once from
already stable `useEvent` methods. A stable React context is suitable for distributing this
controller because context consumers will not be notified when the value is unchanged.

### 3. Read the current replica at execution time

The example store's `runCommand(editorId, command)` already calls the command with the current
`displayDemo[editorId]`. Controller command methods should preserve that transaction boundary.
Commands must use the `current` argument for state, selection, actor, and HLC mutation.

Direct `replica` captures should remain only in render derivation and effects that intentionally
react to a committed snapshot. In particular:

- `submitCommand` should read the latest slide-deck UI snapshot through a ref/host getter.
- focus target resolution should read the latest state/registry snapshot through a ref.
- table arrow preview should use the latest snapshot ref, then recompute authoritatively inside
  `submitCommand(current => ...)` as it already does.
- clipboard payload creation should obtain the current replica from a getter or execute inside a
  current-replica callback; it should not close over the render's broad `replica`.
- image upload completion must continue using its captured retained-selection snapshot, because
  that capture is intentional async behavior rather than stale state.

This distinction should be explicit in tests: current-state reads are late-bound, while async
selection snapshots remain deliberately captured.

### 4. Make live overlay ownership authoritative

Before rows subscribe to `decorationsByBlock`, the connected path needs authoritative overlay
inputs in a subscription-friendly state container:

```ts
type EditorLiveOverlayInputs = {
    dragSelection: EditorSelection | null;
    activeAnnotationBodySelection: EditorSelection | null;
    pendingInlineMarks: PendingInlineMarks;
    hasFocus: boolean;
    isExtendingSelection: boolean;
};
```

For `StoreBlockRichTextEditor`, add these inputs per editor to the existing Zustand store and
replace `baselineOverlayViews` with, or supplement it by, authoritative `overlayViews`. Store
actions should rebuild only the affected editor's overlay with `previousView` reuse.

Do not put hover timers, DOM refs, popover draft text, or restore refs into Zustand merely to make
the overlay authoritative. They are not overlay-builder inputs.

For the controlled package component, use a local host-state adapter with the same interface. It
can continue to use React state and package-local overlay derivation. This adapter is a
compatibility implementation, not a second Zustand store requirement.

An optional adapter shape is preferable to adding five independent controlled props and setters
to `BlockRichTextEditorProps`. It also gives Workstream 4 one boundary through which the connected
shell can supply selectors and current-value reads.

### 5. Move per-block UI maps behind host selectors

The current maps are editor-wide React state:

- `pollModesByBlockId`;
- `slideDeckUiByBlockId`;
- `orphanSlideModesByBlockId`.

Changing one entry rerenders the full package editor and changes map-dependent callbacks. In the
connected path, move these maps into Zustand under an editor id and provide per-block selectors.
In the controlled fallback, the local adapter can retain maps internally.

Store normalized slide-deck values rather than deriving a fresh object from a getter during
render. Reconcile a deck's `currentSlideId` against its current child ids when selecting its row
slice or when the document topology changes. A selector must be able to return the exact previous
object when neither the deck UI nor its slide ids changed.

Poll-mode transition from `edit` to `view` currently also moves selection out of hidden children.
That behavioral side effect belongs in the controller action, not in a bare Zustand setter.

### 6. Isolate drag status without over-moving imperative drag state

`useBlockReorder` already keeps row elements and pending pointer state in refs, which is the right
ownership. Its changing `draggingId`, `draggingSubtreeIds`, and `dropTarget` currently flow through
the whole render context.

For Workstream 3:

- make `registerRow` and `startDrag` stable controller methods;
- make `onMove` late-bound so `useBlockReorder` does not reinstall pointer listeners merely
  because command callbacks changed;
- package changing drag status as a separate snapshot, not part of the controller;
- keep table cell drag target in the same changing-status category.

Workstream 4 can then expose a per-block drag selector containing only `isDragging`,
`isDraggingRoot`, and the applicable drop indicator. Moving DOM nodes or pointer gesture refs into
Zustand would add complexity without improving subscriptions.

### 7. Preserve plugin compatibility through adapters

The public `BlockEditorBlockRenderContext` is broad and method-oriented. Changing it in Workstream
3 would unnecessarily combine controller stabilization with the table/columns topology work
reserved for Workstream 6.

Keep the plugin API for now, but build each plugin context from:

- the row's selected render snapshot;
- stable controller services;
- temporary compatibility getters for broad state-dependent operations.

Do not store one global plugin render-context object if its render methods need the current block
id or row snapshot. A small per-row adapter allocation is acceptable; the important property is
that unrelated rows are not rendered to create it. Workstream 6 can later add id-topology helpers
without changing the command controller.

## Proposed Implementation Sequence

### Phase 1: Add identity primitives and tests

1. Add a package-local `useEvent` helper with a focused hook test.
2. Add tests proving a stable callback invokes the latest implementation after rerender.
3. Add a test proving intentionally captured async selection data is not replaced by the latest
   selection.

### Phase 2: Extract the stable controller

1. Classify current `RenderBlockContext` functions as controller actions or changing data.
2. Convert row-facing command, selection, clipboard, popover, drag, and block-UI handlers to
   stable event functions.
3. Assemble one stable controller object.
4. Replace inline wrapper lambdas in the row render call with named stable controller methods.
5. Add instrumentation or a test-only identity probe showing controller and method identities do
   not change across selection, document, focus, and per-block UI updates.

This phase can remain inside `BlockRichTextEditor.tsx` initially. Extracting a module is useful
only after the controller type stops changing.

### Phase 3: Add the host-state adapter

1. Define a store-agnostic interface for current snapshot reads, live overlay input updates, and
   per-block UI reads/updates.
2. Implement the existing controlled/local adapter without changing public behavior.
3. Implement the Zustand adapter in `examples/block-rich-text`.
4. Move live overlay inputs and per-block UI maps for the connected path into Zustand.
5. Derive authoritative `overlayViews.left/right` with previous-view reuse.
6. Keep or remove `baselineOverlayViews` based on whether any focused tests still need them; do not
   leave both names ambiguous.

### Phase 4: Connect stored views and remove duplicate derivation

1. Let the connected shell supply the store-owned document and live overlay views to the package
   shell through the adapter/internal integration boundary.
2. Keep local derivation for the public controlled component.
3. Assert registry, document view, and overlay view provenance at the boundary in development or
   tests.
4. Verify that the connected path no longer calls the document builder a second time.

### Phase 5: Prepare the Workstream 4 handoff

1. Expose a stable controller provider or narrow package primitive that the future
   `StoreBlockNode(editorId, blockId)` can consume.
2. Separate root-id recursion inputs from full render-tree node objects.
3. Leave `EditableBlock` and `RichTextEditableSurface` behavior unchanged.
4. Document the exact per-block UI and overlay selectors Workstream 4 should use.

Do not add `memo(BlockNode)` as a completion criterion for this workstream. Until the component
subscribes by id and no longer receives changing node/context objects, memoization is either
ineffective or vulnerable to stale data.

## Expected File Surface

Likely package changes:

- `packages/block-editor/src/BlockRichTextEditor.tsx`
- a small new package-local stable-event/controller module if extraction improves testability
- focused package tests for callback identity and current-snapshot behavior
- possibly a narrow package subpath for the controller/provider or editable-row primitive

Likely example changes:

- `examples/block-rich-text/src/editorStore.ts`
- `examples/block-rich-text/src/editorStore.test.ts`
- `examples/block-rich-text/src/StoreBlockRichTextEditor.tsx`
- focused `App.test.tsx` coverage for focus, selection, poll, slides, clipboard, and annotation
  behavior if those paths cross the new adapter

Avoid changing table or columns renderer topology in this workstream. Avoid moving annotation body
rendering onto per-id subscriptions; that remains Workstream 5 after the general row path exists.

## Verification Strategy

### Identity tests

- Controller object identity is stable after a selection-only store update.
- Controller object identity is stable after a document edit.
- Controller object identity is stable after focus/pending-mark changes.
- Poll/slide/orphan updates preserve controller identity and unrelated per-block UI slice identity.
- A stable controller method observes the newest replica, live overlay inputs, user id, and
  registry-dependent availability state.

### Behavior tests

- Text insert/delete commands still use the current displayed selection.
- Table arrow navigation previews and commits against the current replica.
- Poll edit-to-view transition still relocates a selection from hidden children.
- Slide full-screen selection constraints use the current deck UI.
- Copy/cut/paste use current state, while delayed image upload uses its captured selection.
- Annotation-body commands still update the active body and toolbar state correctly.
- Undo/redo and plugin dispatch remain functional through stable methods.
- Block and table drag listeners commit through the latest command implementation.

### Existing commands

Use the repository's corrected Vitest invocation shape:

```sh
pnpm --filter @umkehr/block-editor test
pnpm --filter @umkehr/block-editor typecheck
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/editorStore.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text build
git diff --check
```

The existing render instrumentation may remain broadly noisy in Workstream 3. The meaningful
success assertion here is stable controller/current-value behavior. Bounded row fanout belongs in
Workstream 4 and the dedicated Workstream 7 performance tests.

## Risks

### Stable identity can hide stale state

This is the primary risk. Every stable method must either operate on the `current` replica supplied
inside the store command transaction or read an explicitly latest ref/host snapshot. Tests should
exercise a rerender between obtaining the method and invoking it.

### Preview and commit can observe different snapshots

Table navigation currently previews synchronously for event-handling decisions and recomputes
inside the command transaction. Preserve the double computation. The preview may use the latest
committed ref, while the transaction remains authoritative.

### Moving focus into Zustand can create unnecessary store traffic

`hasFocus` is an overlay input and therefore belongs in authoritative connected host state, but it
should update only on actual focus-boundary changes. Pointer refs, hover state, and DOM restore
details should remain local.

### Controlled and connected paths can drift

Both paths must use the same controller and shell behavior, differing only in host-state adapter
implementation. Forking `BlockRichTextEditor` into copied local and Zustand components would make
regressions likely.

### Public API expansion can harden transitional internals

Prefer narrow subpath exports or an internal integration prop over exporting `RenderBlockContext`.
The controller should expose user actions, not current internal maps or CRDT implementation
details.

### Per-block getters can still allocate

Slide-deck UI currently constructs a new object on every getter call. Moving a map without
stabilizing its values will still defeat selector equality. Store normalized, reusable values and
test reference identity for unrelated block ids.

## Open Questions

1. **Is the store-connected shell intended to remain example-specific, or should
   `@umkehr/block-editor` expose a reusable external-store adapter?**

   Recommendation: keep Zustand-specific code in the example, but expose a store-agnostic package
   host/controller boundary. This preserves the current package direction without making Zustand
   a package dependency.

2. **Should Workstream 3 replace `baselineOverlayViews` with authoritative `overlayViews`, or keep
   both temporarily?**

   Recommendation: add authoritative live overlays and remove/rename the baseline field once its
   focused tests are migrated. Two similarly named overlay sources are too easy for Workstream 4
   selectors to confuse.

3. **Where should the controlled fallback keep live overlay inputs and per-block UI maps?**

   Recommendation: a local host-state adapter owned by `BlockRichTextEditor`. It may use React
   state internally, provided the controller reads it through latest refs and the adapter shares
   behavior with the Zustand implementation.

4. **Should the stable controller be a public root export?**

   Recommendation: no, not initially. Export it from a narrow package subpath only if the
   example-level `StoreBlockNode` must import it. Keep the existing public controlled component as
   the supported root API.

5. **Should drag/drop status move into Zustand now?**

   Recommendation: keep pointer gesture state and DOM row refs local. Expose a separate changing
   drag snapshot and stable actions in Workstream 3; add per-block Zustand-visible drag slices
   only when Workstream 4 implements row selectors.

6. **Should attachments become per-id subscriptions in this workstream?**

   Recommendation: defer their row selector to Workstream 4. Ensure only that controller methods
   read the latest attachment store and that the future row slice can select one attachment rather
   than the full map.

7. **Should `BlockNode` move into its own module now?**

   Recommendation: only as the final Workstream 3 handoff if required to expose a narrow row
   primitive. Moving it before controller/data separation would merely export the mega-context.

8. **What is the exact completion test for Workstream 3?**

   Recommendation: stable controller identity plus latest-state behavior across representative
   updates, authoritative connected overlays, stable per-block UI slices, and removal of duplicate
   connected-path view derivation. Do not require bounded editable-surface renders until
   Workstream 4.

## Definition of Done for Workstream 3

- The connected editor has one authoritative document view and one authoritative live overlay per
  editor.
- Row-facing controller object and method identities remain stable across document, selection,
  focus, popover, and per-block UI updates.
- Stable methods use current store/host snapshots and have focused stale-closure regression tests.
- Poll, slide-deck, and orphan-slide UI state is available through stable per-block values and
  actions.
- Drag actions are stable and changing drag data is isolated from the controller.
- DOM restoration refs, gesture refs, and hover timers remain local.
- The controlled `BlockRichTextEditor` behavior and API continue to work through the local adapter.
- No Zustand dependency is added to `@umkehr/block-editor`.
- Workstream 4 can implement `StoreBlockNode(editorId, blockId)` without receiving the broad
  `replica` or current `RenderBlockContext` and without closing over changing shell state.
