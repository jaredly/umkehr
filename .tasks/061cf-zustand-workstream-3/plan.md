# Plan: Stabilize the Editor Shell and Command Callbacks

Last updated: 2026-07-15.

## Goal

Give the block editor a stable action boundary and an authoritative connected UI/overlay source so
Workstream 4 can add `StoreBlockNode(editorId, blockId)` subscriptions without stale event handlers
or duplicate document/overlay derivation.

At completion:

- row-facing command, selection, clipboard, popover, drag, and per-block UI methods live on one
  stable editor controller;
- controller object and method identities do not change when document, selection, focus, overlay,
  or per-block UI state changes;
- controller methods operate on the latest replica and UI snapshot at invocation time;
- the example Zustand store owns authoritative live overlay inputs and `overlayViews.left/right`;
- poll, slide-deck, and orphan-slide UI maps are store-owned in the connected path and expose
  stable per-block values;
- the connected editor consumes the store's registry, document view, overlay view, and host UI
  state without deriving document/overlay views again inside the package;
- the public controlled `BlockRichTextEditor` continues to work through a package-local host
  adapter;
- DOM restoration refs, pointer gesture refs, focus targets, upload selection snapshots, and
  hover timers remain local;
- changing drag status is separated from stable drag actions;
- the Workstream 4 row path can consume a stable controller without receiving the current broad
  `replica` or `RenderBlockContext`.

This workstream does not implement per-block React subscriptions, annotation-by-id rendering,
table/columns id topology, or bounded fanout assertions.

## Decisions

- Keep Zustand in `examples/block-rich-text`; do not add it to `@umkehr/block-editor`.
- Add a store-agnostic optional host-runtime boundary to the package editor. The connected example
  supplies a Zustand-backed runtime, while the existing controlled component creates a local
  adapter with the same behavior.
- Keep the current `BlockRichTextEditorProps` compatibility inputs. Do not require existing
  consumers to construct a store or controller.
- Replace the connected store's explicitly baseline `baselineOverlayViews` with authoritative
  `overlayViews` after live overlay inputs are store-owned. Do not keep two ambiguous overlay
  sources after migration tests are updated.
- Put actions only on the stable controller. Changing state, views, maps, selection, active
  popovers, and drag status are snapshots/selectable data, not controller fields.
- Use a package-local `useEvent`-style helper. Do not use `useEffectEvent`, because controller
  methods are invoked from child event handlers and the package supports React 18+.
- Late-bind current state deliberately. Use the `current` replica supplied by `onCommand` for
  authoritative command work and latest refs/host getters for synchronous previews and DOM work.
- Preserve intentional captures such as the retained selection saved before an asynchronous image
  upload.
- Move connected poll, slide-deck, and orphan-slide maps into Zustand. Keep normalized, reusable
  per-block values so selectors do not allocate on read.
- Keep block-reorder DOM refs and pointer gesture state inside `useBlockReorder`. Isolate its
  changing status and make its actions/commit callback stable.
- Preserve the existing plugin render-context API during this workstream. Adapt it to stable
  controller services; leave id-topology API changes to Workstream 6.
- Do not export `RenderBlockContext`. Export a narrow controller/provider or editable-row
  primitive from a package subpath only if the Workstream 4 handoff requires it.
- Do not add `memo(BlockNode)` as a Workstream 3 optimization. The node still receives changing
  render data until Workstream 4 replaces object recursion with id subscriptions.

## Proposed Package Boundary

The exact type names may be adjusted during implementation, but keep these responsibilities
separate.

### Host snapshot

The optional connected runtime supplies current data, not command implementations:

```ts
type BlockEditorLiveOverlayInputs = {
    dragSelection: EditorSelection | null;
    activeAnnotationBodySelection: EditorSelection | null;
    pendingInlineMarks: PendingInlineMarks;
    hasFocus: boolean;
    isExtendingSelection: boolean;
};

type BlockEditorPerBlockUi = {
    pollModesByBlockId: Readonly<Record<string, PollEditorMode>>;
    slideDeckUiByBlockId: Readonly<Record<string, SlideDeckUiState>>;
    orphanSlideModesByBlockId: Readonly<Record<string, OrphanSlideDisplayMode>>;
};

type BlockEditorHostSnapshot = {
    documentView: BlockDocumentView;
    overlayView: EditorOverlayView;
    liveOverlayInputs: BlockEditorLiveOverlayInputs;
    perBlockUi: BlockEditorPerBlockUi;
};
```

The package must validate that supplied document and overlay views use the same registry and
current replica state/selection expected by the shell. These assertions can be test-only or
development invariants if production validation would be too expensive.

### Host mutations

The connected runtime also supplies stable mutation entry points for host-owned UI state:

```ts
type BlockEditorHostActions = {
    updateLiveOverlayInputs(update: Partial<BlockEditorLiveOverlayInputs>): void;
    resetLiveUi(): void;
    setPollMode(blockId: string, mode: PollEditorMode): void;
    updateSlideDeckUi(
        blockId: string,
        update: (current: SlideDeckUiState) => SlideDeckUiState,
    ): void;
    setOrphanSlideMode(blockId: string, mode: OrphanSlideDisplayMode): void;
};
```

Prefer semantic setters if partial overlay updates make invariants unclear. In either form, these
actions update storage only. Behavioral side effects, such as moving selection when a poll exits
edit mode, stay in the editor controller.

### Stable controller

The controller groups stable actions used by rows and plugin adapters:

- registry/plugin command dispatch;
- edit and block-control transactions;
- undo and redo;
- focus and selection restoration;
- horizontal, vertical, table, and multi-selection movement;
- clipboard copy/cut/paste;
- inline mark, link, code, embed, and annotation entry points used by rows;
- annotation popover enter/leave/open methods used by rows;
- block row registration and drag start;
- table cell drag-target mutation;
- poll, slide-deck, and orphan-slide UI mutations;
- keystroke and input-performance reporting.

Do not put getters used during render on this controller. Workstream 4 must select render data by
id instead of imperatively reading a controller snapshot.

## Phase 1: Establish Stable Event Semantics

### Add a package-local helper

Add a small hook module, for example
`packages/block-editor/src/useStableEvent.ts`:

1. Store the latest implementation in a ref.
2. Return one callback created with an empty dependency array.
3. Preserve argument and return types.
4. Avoid a new dependency on `@umkehr/react-core` for this one helper.
5. Add a short comment only if needed to distinguish current-value late binding from ordinary
   `useCallback` memoization.

Do not mechanically replace every `useCallback` in `BlockRichTextEditor`. Use the helper at the
row/controller boundary and where an effect/listener must call the latest implementation.

### Add focused hook tests

Add a package test that proves:

1. The returned function has the same identity after rerender.
2. Invoking the old reference after rerender calls the newest implementation.
3. Arguments and return values are forwarded.
4. Unmount does not leave package-owned listeners or work pending.

Use the repository's existing DOM test harness or Vitest React pattern. Do not add a new test
framework.

### Introduce latest snapshot refs

Inside `BlockRichTextEditor`, create explicit latest refs for values row-facing methods must read:

- `replica`;
- authoritative registry;
- host snapshot/actions when supplied;
- local live overlay inputs when using the fallback;
- retained inline-mark sessions;
- local popover/controller values that must be current;
- callback props such as `onCommand`, `onUndo`, `onRedo`, attachment actions, keystroke reporting,
  and performance reporting.

Do not replace transaction-local `current` reads with refs. The command callback argument remains
authoritative once a transaction begins.

### Phase verification

- Focused stable-event tests pass.
- `pnpm --filter @umkehr/block-editor typecheck` passes.
- No user-visible behavior or public prop changes occur in this phase.

## Phase 2: Extract the Stable Editor Controller

### Classify the current mega-context

Audit every `RenderBlockContext` field and classify it as one of:

1. **Controller action**: event/command method that can have stable identity.
2. **Render snapshot**: changing document, overlay, per-block UI, annotation, attachment, or drag
   data that Workstream 4 must select.
3. **Stable configuration**: registry, inline renderer list, feature flags derived from registry.
4. **Imperative local ref**: DOM restore/suppression/gesture/timer state.

Record the classification in code structure rather than a permanent comment table. Remove a field
from `RenderBlockContext` as soon as it is available from the controller or a narrower snapshot.

### Stabilize the command pipeline

Convert these foundational methods to stable-event semantics:

- `focusBlockSelectionTarget`;
- `submitCommand`;
- `liveSelectionSet`;
- `runEditCommand`;
- `makePluginCommandContext` or its current-value inputs;
- `applyCommandEffects`;
- `runPluginCommandInTransaction`;
- `runRegistryCommand`;
- `runBlockControlCommand`;
- annotation-body command dispatch.

Requirements:

1. `submitCommand` continues to call `onCommand(current => ...)` and uses `current` for state,
   selection, actor, and clock.
2. Full-screen slide constraints read the latest slide-deck UI values.
3. Command effects route through active host actions/local adapter setters.
4. Registry command availability reads the latest authoritative registry/configuration.
5. Pending and retained inline marks used in command contexts are current at invocation time.
6. Undo and redo use latest callback props without changing controller identity.

### Stabilize selection and DOM methods

Convert row-facing movement and focus methods to stable controller methods:

- caret movement;
- horizontal/vertical multi-selection movement;
- visual-intent selection extension;
- table selection movement/extension;
- block selection and drag-from-handle entry points;
- selection scheduling/restoration entry points.

For table arrow navigation:

1. Use the latest committed replica ref for the synchronous preview that decides whether the
   browser event is handled.
2. Recompute the result inside `submitCommand(current => ...)`.
3. Treat the transaction result as authoritative.
4. Preserve vertical-caret intent and DOM restore behavior.

### Stabilize clipboard and async entry points

Convert copy, cut, paste, current clipboard serialization, and image insertion entry points to
stable methods.

- Current clipboard operations read the latest replica, selection, and attachment store.
- Pending image upload keeps its deliberately captured retained selection.
- Paste event de-duplication and propagation behavior remain unchanged.
- Async image completion calls the latest attachment merge/command callbacks.

### Assemble one controller object

1. Group stable methods into a `BlockEditorController` object.
2. Create the object once per mounted editor.
3. Replace fresh inline wrappers in the `renderRootBlockNodes` call with named stable methods.
4. Pass the controller separately from changing render data.
5. Use a stable React context for the controller if it simplifies the Workstream 4 handoff.
6. Do not put the latest snapshot ref itself in public API.

It is acceptable to keep the controller hook in `BlockRichTextEditor.tsx` during initial
conversion. Extract it once the type and dependencies are clear enough to test without the full
editor.

### Add controller identity and stale-closure tests

Add a narrow test-only probe rather than relying only on render counters. Assert that:

- controller object and representative method references are exactly reused after a selection
  update;
- identities remain stable after a document edit;
- identities remain stable after focus and pending-mark updates;
- an old method reference observes a newly supplied replica/callback after rerender;
- a command executes against the store's current replica, not the replica from the render that
  produced the handler;
- table preview uses the newest committed snapshot;
- intentionally captured upload selection remains captured.

### Phase verification

- Focused package controller tests pass.
- Existing package editor tests pass.
- `pnpm --filter @umkehr/block-editor typecheck` passes.
- Existing example app tests pass after rebuilding package declarations if required.

## Phase 3: Add Authoritative Connected UI State

### Replace baseline overlay state shape

Update `examples/block-rich-text/src/editorStore.ts` with per-editor live UI state:

```ts
type EditorLiveOverlayInputs = Record<EditorId, BlockEditorLiveOverlayInputs>;
type EditorPerBlockUi = Record<EditorId, BlockEditorPerBlockUi>;
type EditorOverlayViews = Record<EditorId, EditorOverlayView>;
```

Add root fields with clear names, for example:

- `liveOverlayInputs`;
- `perBlockUi`;
- `overlayViews`.

Remove `baselineOverlayViews` after its tests and consumers use `overlayViews`. Do not alias one to
the other indefinitely.

Initial live overlay inputs match the current editor defaults:

- no drag selection;
- no active annotation-body selection;
- empty pending inline marks;
- not focused;
- not extending selection.

Use shared immutable empty maps/objects only where actions never mutate them in place.

### Derive authoritative overlays

Change the store runtime derivation so each overlay uses:

- the current `documentViews[editorId]`;
- current displayed retained selection;
- previous `overlayViews[editorId]`;
- that editor's current live overlay inputs;
- stable registry-derived active mark types and floating-destination flag.

All history/runtime paths must preserve the existing view identity behavior:

- selection-only update reuses both document views and changes only the affected overlay;
- document edit rebuilds affected document views and overlays with per-entry reuse;
- offline peer remains isolated;
- replay, reset, fixture replacement, import, queue flush, undo, and redo align view provenance with
  `displayDemo`.

### Add focused host UI actions

Add store actions for:

- focus boundary changes;
- drag selection changes;
- selection-extension changes;
- active annotation-body selection changes;
- pending inline mark replacement/update/clear;
- poll mode by editor/block;
- slide-deck UI by editor/block;
- orphan-slide mode by editor/block;
- resetting transient editor UI for one or both editors.

Overlay-input actions should rebuild only the affected editor overlay. They should not replay
history or rebuild document views.

Per-block UI actions must:

- return the existing outer/per-editor map when an update is a semantic no-op;
- reuse unrelated block values and maps;
- store normalized slide-deck objects rather than allocating them in selectors;
- preserve poll edit-to-view behavioral side effects for the controller rather than performing
  selection commands inside raw storage actions.

### Reconcile slide-deck UI with document topology

When a runtime document update changes slide children:

1. Validate each stored deck's `currentSlideId` against current child ids.
2. Fall back to the first slide or `null` exactly as the current package getter does.
3. Reuse the existing deck UI object when mode, full-screen state, and normalized current slide are
   unchanged.
4. Avoid scanning or copying unrelated per-block UI maps on overlay-only updates.

Extract a pure helper and test it if reconciliation inside `runtime(...)` becomes difficult to
reason about.

### Reset semantics

The current `resetSignal` effect clears selection-extension/drag state, poll modes, pending marks,
retained marks, and popover/menu state. Preserve that behavior:

- store-backed live overlay and per-block UI state reset through a store action;
- package-local retained marks and popover/menu draft state reset locally;
- no reset action is dispatched repeatedly for the same signal;
- controlled fallback behavior remains unchanged.

### Store tests

Extend `editorStore.test.ts` to cover:

1. Initial overlay provenance and defaults.
2. Focus-only overlay update with exact document-view reuse.
3. Drag-selection and selection-extension overlay changes.
4. Active annotation-body selection affecting only the selected editor overlay.
5. Pending-mark updates and clears.
6. Poll update preserving unrelated poll entries and all views.
7. Slide UI normalization and unrelated deck identity reuse.
8. Orphan-slide mode update preserving unrelated entries.
9. Reset clearing transient UI maps and rebuilding only required overlays.
10. Unrelated user id, rainbow, keystroke, attachment, and performance updates preserving all view
    and per-block UI identities.

### Phase verification

- `pnpm --filter @umkehr/example-block-rich-text exec vitest run src/editorStore.test.ts`
- `pnpm --filter @umkehr/example-block-rich-text build`
- `git diff --check`

The connected component can still use the old local package UI during this phase. Do not present
the store overlay as authoritative to rendering until Phase 4 switches all corresponding event
mutations to the host actions.

## Phase 4: Add the Package Host Adapter

### Define a store-agnostic optional runtime

Add package types for the host snapshot/actions and an optional integration prop to
`BlockRichTextEditorProps`. Keep the prop narrow, for example one `hostRuntime` object rather than
many independent state/setter props.

Requirements:

1. Existing callers that omit the runtime compile and behave exactly as before.
2. The runtime contains no Zustand types or hooks.
3. A supplied runtime's registry/document/overlay provenance agrees with the editor's replica and
   selected registry.
4. Supplied action identities may be stable, but the controller still late-binds them so callers
   cannot accidentally invalidate row actions.

### Implement the controlled local adapter

Refactor the current package-local state into an adapter used when no external runtime is supplied:

- live overlay inputs continue to use local React state;
- document and live overlay builders continue to use previous-view identity reuse;
- poll, slide-deck, and orphan-slide maps remain local;
- local setters implement the same semantic no-op and normalization rules as the connected host;
- reset behavior remains local;
- retained inline marks, popover draft state, DOM refs, timers, and gestures remain package-local.

Hooks must remain unconditional. If the external runtime is supplied, local hooks may still be
initialized, but local document/overlay builders must short-circuit to the supplied views rather
than performing duplicate derivation.

One acceptable pattern is:

```ts
const documentView = useMemo(
    () => hostRuntime?.snapshot.documentView ?? buildBlockDocumentView(/* local inputs */),
    [hostRuntime?.snapshot.documentView, registry, replica.state],
);
```

Apply the same rule to the overlay. Ensure the selected host source is consistent for the whole
render; do not mix an external document view with a local overlay.

### Route all migrated mutations through the adapter

Replace direct setters for host-owned fields with adapter actions:

- focus/blur;
- drag selection;
- extension mode;
- active annotation-body selection;
- pending inline marks;
- poll modes;
- slide-deck UI;
- orphan-slide mode;
- command effects that update any of those fields;
- reset.

Local-only retained marks and popover drafts can retain direct local setters, but controller
methods must access them through latest refs.

### Phase verification

Run package and example tests with no external runtime first. This validates the controlled
fallback before the connected editor switches over:

- package tests;
- package typecheck;
- at least one non-Zustand controlled consumer build/test, such as `examples/app-block-notes`, if
  its workspace scripts support a focused check;
- focused example app tests still using the compatibility path.

## Phase 5: Connect the Zustand Runtime and Remove Duplicate Derivation

### Build stable connected actions

Update `examples/block-rich-text/src/StoreBlockRichTextEditor.tsx`:

1. Continue obtaining the stable vanilla store API through `useEditorStoreApi`.
2. Create host action methods that capture only `editorId` and the store API, then call
   `store.getState()` at invocation time.
3. Do not close over selected UI maps or views in action callbacks.
4. Keep existing command, undo, redo, connectivity, attachment, keystroke, and perf callbacks
   stable by the same pattern.

### Select the authoritative host snapshot

Select, with deliberate equality:

- `documentViews[editorId]`;
- `overlayViews[editorId]`;
- `liveOverlayInputs[editorId]`;
- `perBlockUi[editorId]`;
- the stable registry.

Use individual selectors or a composite selector with `shallow`. Do not select the entire root
store. The compatibility shell may still rerender for every selected view/UI change in this
workstream; Workstream 4 will move row data to per-id selectors.

### Supply the package runtime

Pass one host-runtime object to `BlockRichTextEditor`:

- memoize the wrapper from selected snapshots and stable actions;
- keep current broad `replica` prop for shell/header/effects and controlled API compatibility;
- pass the exact store registry already used to derive the views;
- ensure every focus, drag, mark, annotation-body, poll, slide, and orphan-slide mutation now
  targets the store, not ignored local fallback state.

### Prove duplicate derivation is gone

Add a narrow package builder probe or test-only instrumentation if needed. Assert that the
connected path:

- uses the exact store `documentView` and `overlayView` objects;
- does not call `buildBlockDocumentView` or `buildEditorOverlayView` again for those snapshots;
- continues to derive locally when no host runtime is supplied.

Avoid production version counters solely for this assertion.

### Connected behavior tests

Exercise representative paths through `App.test.tsx`:

- focus and blur update authoritative overlay behavior;
- mouse/keyboard selection and extension use live overlay inputs;
- text editing and toolbar marks use current state;
- poll edit/view mode and hidden-child selection relocation;
- slide current item, overview/presentation/full-screen transitions, and selection constraint;
- orphan slide mode;
- annotation-body focus/selection and toolbar commands;
- copy, cut, paste, and image upload selection capture;
- undo/redo and online/offline edits;
- block/table drag smoke coverage where existing test helpers support it.

### Phase verification

- Focused store tests pass.
- Focused app tests pass with the corrected Vitest invocation shape.
- Package tests/typecheck pass.
- Example build passes.
- A controlled fallback consumer still builds/tests.

## Phase 6: Isolate Drag Status and Prepare the Row Handoff

### Stabilize `useBlockReorder` integration

Update `useBlockReorder` only as needed to support stable actions:

1. Keep row elements, pending drag, dragging ids, and pointer gesture state in refs/local hook
   state.
2. Late-bind `onMove` so pointer listeners do not reinstall because command callback identity
   changed.
3. Keep `registerRow` and `startDrag` exact-identity stable.
4. Return changing drag status as a separate snapshot:
   - dragging root id;
   - dragging subtree ids;
   - block drop target.
5. Keep table cell drag target in the changing render-data category.

Do not move DOM elements, native events, pointer ids, or pending gestures into Zustand.

### Narrow the remaining render boundary

Refactor the call shape around `renderRootBlockNodes`, `BlockNode`, and
`pluginBlockRenderContext` so the code clearly receives:

- stable controller;
- stable configuration;
- changing compatibility render snapshot.

The compatibility snapshot may still be broad in this workstream. Its purpose is to make the
Workstream 4 replacement mechanical and to prevent actions from being added back to the changing
snapshot.

Remove fresh row-facing wrapper lambdas. If availability checks are required, put them in stable
controller methods that read the latest registry-derived configuration.

### Expose the minimum Workstream 4 primitive

Choose the smallest package boundary needed for an example-level
`StoreBlockNode(editorId, blockId)`:

- a stable controller context/provider;
- an editable-block presentational primitive;
- typed render options and configuration required by that primitive.

Prefer a narrow package subpath. Do not export:

- `RenderBlockContext`;
- full replica getters for use during render;
- all-block or full-annotation maps;
- recursive object-render helpers as the intended new API.

If Workstream 4 can remain inside a package integration component and receive selector functions
without exposing internals, document that choice and omit unnecessary exports.

### Handoff tests

- Stable controller context consumers do not rerender when only the controller's underlying
  latest snapshot changes.
- Drag action identities remain stable across drag-status updates.
- Latest `onMove` implementation is used after a rerender.
- Existing drag/drop behavior tests pass.
- A test-only row/controller consumer can invoke current commands without receiving a replica prop.

## Phase 7: Full Verification and Cleanup

### Remove transitional state and plumbing

After both connected and controlled paths pass:

- remove `baselineOverlayViews` and baseline-only constants/tests that no longer serve another
  purpose;
- remove duplicate connected-path document/overlay refs and derivation;
- remove direct setters bypassed by the host adapter;
- remove stale `useCallback` dependency chains replaced by stable events;
- remove controller methods from changing compatibility snapshots;
- remove unused broad props from internal helpers, but keep the public controlled API intact;
- avoid unrelated formatting or component extraction.

### Required verification

Run:

```sh
pnpm --filter @umkehr/block-editor test
pnpm --filter @umkehr/block-editor typecheck
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/editorStore.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text build
pnpm run typecheck:examples
git diff --check
```

Use the corrected Vitest shape with no extra `--` before `run`. If the example resolves package
types through generated `dist` declarations, rebuild `@umkehr/block-editor` before diagnosing an
example type failure.

### Manual smoke checks

- type, delete, paste, and move the caret in both editors;
- create cross-block, block-level, table-cell, and multi-selections;
- use toolbar and keyboard inline marks;
- open/edit/close link, code, embed, and annotation popovers;
- edit annotation bodies and return focus to the main document;
- switch poll modes and verify hidden-child selection relocation;
- use slide overview/presentation/full-screen and orphan-slide modes;
- drag ordinary blocks and table cells;
- upload an image after changing the live selection;
- undo/redo and toggle editors online/offline;
- reset, import, and replace fixtures, confirming transient UI state clears.

### Implementation log

Create `implementation-log.md` while implementing. Record:

- each completed phase;
- verification commands and outcomes;
- any public/internal API name that differs from this plan;
- stale-closure or reset regressions found and their fixes;
- the final Workstream 4 package boundary;
- tasks intentionally left for Workstreams 4-7.

Keep the log concise; retain architectural rationale in `research.md` and this plan.

## Completion Criteria

- Stable-event tests prove latest-implementation behavior with exact callback identity reuse.
- The editor controller and representative methods retain identity across selection, document,
  focus, pending-mark, popover, poll, slide, orphan-slide, and drag-status updates.
- Current-state commands execute against the latest store replica; intentional async selection
  snapshots remain captured.
- The example store owns live overlay inputs, authoritative overlay views, and normalized
  per-block UI maps for both editors.
- Overlay-only actions do not rebuild document views or replay history.
- Unrelated per-block UI entries retain exact identity.
- The connected package path consumes exact store-owned registry/document/overlay objects and
  performs no duplicate view derivation.
- The controlled package path still derives locally and passes existing package/example tests.
- Poll, slide, annotation-body, clipboard, image-upload, reset, undo/redo, and online/offline
  behavior remain correct.
- Drag action identity is stable and changing drag state is isolated from the controller.
- DOM restore refs, gesture refs, focus targets, upload snapshots, and hover timers remain local.
- No Zustand dependency is added to `@umkehr/block-editor`.
- No per-row subscription, annotation subscription, table/columns topology, or performance-fanout
  assertion is mixed into this workstream.
- Workstream 4 has a documented narrow path to render a block by `editorId` and `blockId` using
  store selectors plus the stable controller.

## Deferred Work

1. **Per-block subscriptions:** Workstream 4 replaces recursive node-object rendering with
   `StoreBlockNode(editorId, blockId)` and per-id document/overlay/UI selectors.
2. **Annotation subscriptions:** Workstream 5 makes sidebar, footnote, floating popover, and body
   blocks subscribe by annotation/block id.
3. **Table and columns/card topology:** Workstream 6 replaces plugin object recursion with narrow
   id-based topology services.
4. **Fanout and performance assertions:** Workstream 7 adds bounded editable-surface render counts
   and revives/replaces the many-block timing test.
5. **Broad compatibility cleanup:** Workstream 8 removes or isolates remaining recursive object
   helpers and stale public fallback plumbing after the subscribed path is proven.
