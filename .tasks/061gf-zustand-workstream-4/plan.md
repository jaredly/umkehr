# Plan: Real Per-Block Zustand Subscriptions

Last updated: 2026-07-15.

## Goal

Replace the Zustand-connected editor's broad object-recursive document render with id-recursive,
per-block subscriptions while preserving the existing controlled `BlockRichTextEditor` behavior.

At completion:

- the connected document root subscribes to stable root placement data rather than `renderTree`;
- each connected block node is keyed by block id and subscribes to an identity-preserved block
  render snapshot;
- selection-only updates wake only blocks whose selection projection or decorations changed;
- text edits wake the edited row in each affected replica plus explicitly dependent neighbor or
  structural rows;
- unchanged nested siblings are not revisited when a deep row changes;
- rows receive stable controller actions without a changing `RenderBlockContext`;
- the full CRDT state, full selection, full attachment map, full annotation maps, and full visible
  block set are not row subscription inputs;
- block reorder status is selectable by block id without a changing drag context waking all rows;
- ordinary blocks and compatible built-in renderers use the connected path;
- structural renderers that still require recursive node objects are isolated behind an explicit
  compatibility boundary for Workstream 6;
- the controlled public editor continues using a tested compatibility document body;
- render instrumentation proves bounded selection and edit fanout before Workstream 7 expands the
  performance matrix.

## Scope Decisions

- Keep Zustand in `examples/block-rich-text`; do not add it to `@umkehr/block-editor`.
- Add a store-agnostic external-store adapter to the package host runtime.
- Cache root and block render snapshots in the example store. Do not rely on selectors that return
  fresh object literals plus equality functions that ignore fields.
- Keep `BlockEditorController` as the stable row action surface. Do not add render getters to it.
- Split the package document body into connected and compatibility components. Do not use
  conditional hooks in a shared block component.
- Keep the current broad path for controlled package consumers during this workstream.
- Make core editable rendering operate without the full `CachedState` reference as a row prop.
- Project primary selection by block. Cross-block middle rows use decorations and do not receive
  the changing full range object.
- Project popover text, footnote numbers, block-link visibility, and image attachments to only the
  rows that reference them.
- Treat registry replacement and rainbow-id toggles as legitimate broad invalidations.
- Keep drag gesture refs and hit testing package-local. Expose only identity-preserved per-block
  drag snapshots through a small external-store interface.
- Route ordinary and simple built-in renderer output through the connected path.
- Isolate table and column/card recursive renderer topology for Workstream 6.
- Convert straightforward slide UI selection if it can use explicit block snapshots; otherwise
  keep slide-owned child topology behind the same documented compatibility boundary.
- Do not implement annotation sidebar/footer/popover subscriptions in this workstream. Main-row
  inline annotation data must still be projected narrowly so annotation changes do not wake every
  document row.
- Add focused fanout assertions now. Workstream 7 remains responsible for the full fixture matrix,
  final budgets, and revival/replacement of the skipped timing test.

## Proposed Package Contracts

Names may be adjusted to match the surrounding code, but preserve these ownership boundaries.

### Connected store adapter

Add an optional adapter to `BlockEditorHostRuntime`:

```ts
export type BlockEditorConnectedStore = {
    subscribe(listener: () => void): () => void;
    getRootSnapshot(): BlockEditorRootSnapshot;
    getBlockSnapshot(blockId: string): BlockEditorBlockSnapshot | null;
};
```

Requirements:

- the adapter object and methods are stable across store updates;
- `subscribe` follows the `useSyncExternalStore` contract;
- snapshot getters return the exact prior object when their selected data is unchanged;
- a deleted block returns `null` consistently;
- the adapter reads the current store state at invocation time;
- the adapter is absent for controlled consumers;
- connected document and node components receive only this stable adapter, block ids, and other
  stable services as props, so `memo` can isolate them from shell rerenders.

Use React's `useSyncExternalStore` with cached snapshots. Do not add `zustand` to the package. Add
the selector shim to the package only if implementation proves that one cached snapshot per row is
insufficient.

### Root render snapshot

The root snapshot should contain identity-preserved placement data:

```ts
export type BlockEditorRootSnapshot = {
    linearRootIds: readonly string[];
    positionedRoots: readonly BlockEditorPositionedRootSnapshot[];
};
```

Each positioned descriptor must contain the block id plus the stable dimensions, z-index, and
sibling-index inputs required by `positionedBlockStyle`. Preserve the current DOM structure,
positioned layer, ordering, and `data-positioned-block-id` attributes.

### Block render snapshot

Define a store-agnostic package type containing only row render dependencies:

```ts
export type BlockEditorBlockSnapshot = {
    block: RichFormattedBlock;
    childIds: readonly string[];
    charIdsByOffset: readonly string[];
    blockLength: number;
    previousEditableBlockId: string | null;
    previousEditableBlockLength: number;
    nextEditableBlockId: string | null;
    listNumber: number | null;
    selection: EditorSelection | null;
    hasMultipleSelections: boolean;
    decorations: BlockSelectionDecorations | null;
    blockLevelDecoration: BlockLevelSelectionDecorations | null;
    attachment: ImageAttachment | null;
    inlineAnnotationData: BlockInlineAnnotationData;
    referencedBlockVisibility: BlockReferencedVisibility;
    pollMode: PollEditorMode;
    slideDeckUi: SlideDeckUiState;
    orphanSlideMode: OrphanSlideDisplayMode;
    layoutEligible: boolean;
};
```

The exact projected annotation and visibility types should optimize for stable identity and simple
inline rendering. They may be read-only maps if their entries and map identity are reused per row.

Do not include:

- `CachedState`;
- the complete `EditorSelectionSet` or primary selection for unrelated rows;
- all blocks or the object render tree;
- the full attachments map;
- the full annotation/popover/footnote maps;
- the full visible-block id set;
- a fresh callback object;
- package-local drag status.

### Drag snapshot source

Expose a separate stable interface from the reorder integration:

```ts
type BlockEditorBlockDragSnapshot = {
    isDragging: boolean;
    isDraggingRoot: boolean;
    dropTarget: DropTarget | null;
};
```

Rows subscribe by block id. Status changes must reuse snapshots for unaffected block ids. Stable
`registerRow`, `startDrag`, and command actions remain on `BlockEditorController`.

## Phase 1: Define Selector-Ready Derived Data

### Add package snapshot types and pure builders

Create a focused module such as `packages/block-editor/src/connectedEditorView.ts` rather than
expanding `BlockRichTextEditor.tsx` further.

Add pure helpers for:

- root placement snapshots from `BlockDocumentView`;
- flattened previous/next editable block topology;
- block text length lookup;
- block-local selection projection;
- annotation ids referenced by formatted runs;
- per-block popover text and footnote number projection;
- block-link target ids and visibility projection;
- image attachment selection from block metadata;
- layout eligibility by block id;
- assembly and previous-entry reuse of block render snapshots.

Reuse existing helpers from `editorView.ts`, `positionedBlocks.ts`, inline-mark utilities, and block
metadata modules. Do not duplicate annotation or mark parsing with ad hoc string inspection.

### Define selection projection semantics

For the primary resolved selection:

1. A caret is selected only by its block.
2. A text range is selected by its anchor and focus blocks.
3. A same-block range produces one selected row.
4. Registered plugin selections use the registry's focus-block/focus-point services where
   available.
5. Unrelated rows receive `null`, using one stable absence value.
6. The previously selected row's snapshot changes to `null` when selection moves away.
7. Cross-block middle-row visual selection continues through `decorations` and
   `blockLevelDecoration`.

Change internal editable-surface types to allow an absent selection only when the connected row
conversion reaches them. Do not change public plugin types prematurely in this phase.

### Preserve topology identity

Root arrays, positioned descriptors, child id arrays, neighbor descriptors, projected maps, and
block snapshot objects must be reused when equal. Use explicit equality helpers for arrays/maps
and `Object.is` for reused view entries.

Neighbor data follows the current flattened visible editable order, including nested blocks. Add
fixtures/tests for the transition between a nested subtree and the next root. Do not infer
previous/next solely from siblings.

### Package tests

Add focused tests proving:

- selection movement changes only old/new selected block snapshots;
- a selection move within one block changes only that block snapshot;
- a text edit changes the edited block snapshot and only documented neighbor dependencies;
- unchanged child id arrays and root placement snapshots retain identity;
- a deep topology edit changes the parent path that owns changed child ids, not unrelated siblings;
- an annotation body edit does not change blocks that do not reference that annotation;
- changing one footnote/popover value changes only referencing rows;
- changing attachment state changes only the referencing image row;
- adding/removing an unrelated root does not recreate per-block link visibility unless a referenced
  target's visibility changed;
- positioned root descriptors preserve current ordering and sibling-index behavior.

### Phase verification

- New pure-builder tests pass.
- All existing `editorView` tests pass.
- Package typecheck passes.
- No React rendering path changes yet.

## Phase 2: Cache Snapshots In The Example Store

### Extend store state

Add authoritative connected render data per editor to `editorStore.ts`, for example:

```ts
connectedRenderViews: Record<EditorId, {
    root: BlockEditorRootSnapshot;
    blocksById: ReadonlyMap<string, BlockEditorBlockSnapshot>;
}>;
```

Build it from the current document view, overlay view, attachments, per-block UI, and relevant
configuration. Always pass the previous connected render view to the builder.

### Update every derivation path

Rebuild or reuse connected snapshots after:

- history actions and mirrored document edits;
- selection-only transient updates;
- focus, extension, drag-selection, annotation-body selection, and pending-mark updates where they
  affect row data;
- poll/slide/orphan per-block UI changes;
- attachment creation/merge/import and fixture replacement;
- history cursor movement, reset, and import;
- rainbow/config changes only if those values are represented in snapshots.

Do not rebuild connected render views for unrelated store state such as key performance samples,
history status text, user id updates that do not affect row output, or online queue status.

### Avoid duplicate derivation

Centralize the runtime rebuild sequence so document view, overlay view, and connected snapshots are
derived from the same committed state. Avoid separate actions independently rebuilding the same
editor view with inconsistent previous references.

Keep reset semantics aligned with Workstream 3: transient UI resets should reuse document data and
replace only affected overlay/per-block snapshots.

### Store tests

Add identity assertions for:

- selection-only updates;
- local and mirrored text edits;
- per-block UI changes;
- attachments;
- annotation edits;
- fixture replacement and reset;
- unrelated history/status actions;
- block deletion removing its snapshot;
- topology insertion adding only required snapshots and placement changes.

### Phase verification

- Existing and new `editorStore.test.ts` tests pass.
- Package snapshot-builder tests pass.
- Example TypeScript compilation passes.
- No connected React path is enabled yet.

## Phase 3: Add The Stable Connected-Store Adapter

### Extend the host runtime

Add the optional `connectedStore` adapter to `BlockEditorHostRuntime`. Preserve all existing
runtime snapshot/actions fields needed by the shell and compatibility path.

The adapter must be optional so controlled callers require no changes.

### Build the example adapter once

In `StoreBlockRichTextEditor.tsx`:

1. Capture `editorId` and the vanilla store API.
2. Memoize one adapter for that pair.
3. Forward `subscribe` directly to the store.
4. Read `connectedRenderViews[editorId].root` and per-block entries from `store.getState()`.
5. Supply the adapter through `hostRuntime` without recreating it when snapshots change.

The existing broad `documentView`, `overlayView`, and `perBlockUi` selections may remain until the
connected body is active because the shell still uses them. Do not claim shell-level render
isolation in this phase.

### Add package subscription hooks

Add narrow internal hooks:

- `useConnectedRootSnapshot(connectedStore)`;
- `useConnectedBlockSnapshot(connectedStore, blockId)`.

Use `useSyncExternalStore` and identity-cached snapshots. Provide a stable server snapshot or
explicitly document that this editor is client-only, matching existing package behavior.

Keep hooks in components dedicated to the connected path. Do not call them conditionally inside a
component shared with the controlled path.

### Adapter tests

Prove:

- adapter object and method identities survive selection and text edits;
- subscriptions are removed on unmount;
- unchanged `getBlockSnapshot` results are exactly reused;
- deleted block lookup returns `null` and does not retain stale data;
- the controlled editor works with no adapter.

### Phase verification

- Focused adapter tests pass.
- Controller identity test still passes.
- Package and example typechecks pass.
- Existing app tests pass before switching document rendering.

## Phase 4: Extract A Connected Core Editable Row

### Separate stable services from row data

Extract stable package contexts/services for values that rows may share without notifications:

- `BlockEditorController`;
- registry and inline renderer configuration;
- stable annotation/popover actions;
- imperative focus/selection restore refs;
- stable reorder row registration and drag-start actions;
- stable input/keystroke instrumentation methods.

Do not include current state, selection, attachments, annotation maps, per-block UI maps, or drag
status in these contexts.

### Refactor `EditableBlock`

Create a connected row wrapper that receives `BlockEditorBlockSnapshot` and subscribes to drag
status separately. Move the current `renderEditableBlock` row-specific closures inside this
wrapper so parent renders cannot recreate props for every row.

Refactor the core editable component to consume:

- snapshot block/runs/meta/style;
- snapshot neighbor/navigation data;
- snapshot decorations and optional selection;
- projected inline annotation/link data;
- stable controller actions and imperative refs;
- block-local drag status.

Remove the full `CachedState`, global maps, and global `visibleBlockIdSet` from the connected row
equality surface.

### Preserve imperative editable behavior

Keep `RichTextEditableSurface`'s before-input listener, DOM serialization comparison, child
replacement, pending caret/range restoration, math source restoration, and contentEditable event
behavior intact.

Update serialization/render helper inputs to use projected annotation and block-link data. Ensure
an absent connected selection behaves like an unrelated global selection did previously.

Command callbacks must continue to late-bind through `BlockEditorController`; do not execute
commands against snapshot state.

### Core row tests

Add focused tests for:

- typing and deletion;
- horizontal and vertical boundary navigation using snapshot neighbors;
- selection restoration when a row becomes selected;
- active math source cleanup when selection leaves a row;
- inline links, popovers, footnotes, marks, and embeds;
- image attachment changes;
- block selection classes and drop indicators;
- code syntax and ingredient rendering;
- poll mode changes if polls enter the connected path in this phase.

### Phase verification

- Core row tests pass.
- Existing package tests pass.
- Package build and typecheck pass.
- The compatibility renderer remains the active production path until Phase 5.

## Phase 5: Implement Id-Recursive Connected Rendering

### Split document body components

Extract the current render entry point as `CompatibilityBlockDocument`. It may continue receiving
the broad `RenderBlockContext`, but the name and call site must make fallback behavior explicit.

Add `ConnectedBlockDocument` under `BlockEditorControllerContext.Provider`. It should:

- subscribe once to the root snapshot;
- be memoized and receive only the stable connected adapter/services from the shell;
- render linear root ids in order;
- render positioned descriptors in the positioned layer;
- create `ConnectedBlockNode` elements keyed only by block id;
- avoid receiving `renderTree`, all blocks, the overlay view, or drag status.

### Add `ConnectedBlockNode`

Each node should:

1. subscribe to the block snapshot by id;
2. be memoized with props limited to block id, stable adapter/services, and a primitive depth
   adjustment;
3. return `null` safely when its block was deleted during the update;
4. render its own block row or compatible plugin renderer;
5. recurse through subscribed `childIds`;
6. accept an optional numeric base-depth/display-depth adjustment rather than cloned node trees.

Do not pass a newly assembled render-context object through recursion.

This memo boundary is required even with `useSyncExternalStore`: a store subscription prevents
unrelated store notifications from changing the selected snapshot, but it does not by itself stop
a broad editor-shell parent render from invoking an ordinary child again.

### Define renderer compatibility explicitly

Classify built-in block renderers based on their render-time dependencies.

Connected in this workstream where practical:

- paragraph and style-only blocks;
- headings, lists, todos, quotes, callouts, and ingredients;
- code and link preview blocks whose render data is in their block snapshot;
- images using the selected attachment;
- polls using per-block poll UI;
- other leaf/simple wrapper renderers with explicit snapshot dependencies.

Compatibility boundary until Workstream 6:

- tables and table-owned row/cell recursion;
- columns/card boards and their relative-depth recursion;
- slide child layouts that still read arbitrary child/sibling state or clone subtrees.

Add one named adapter for compatibility renderers. It may materialize the necessary node subtree
from current document data, but it must not be used for ordinary blocks. Document its broad
rerender behavior in code tests or implementation notes.

Do not change the public third-party renderer contract in this workstream. Unknown renderers that
cannot be proven snapshot-local should use compatibility behavior.

### Enable the connected body

Select `ConnectedBlockDocument` only when `hostRuntime.connectedStore` exists. Controlled callers
continue using `CompatibilityBlockDocument`.

After enabling it, remove broad document-body inputs from the connected call site. Shell controls,
toolbars, destinations, and popovers may still consume broad editor snapshots until later
workstreams.

### Behavior tests

Run the existing app suite and add coverage for:

- ordinary nested rendering;
- deep nesting and parent/child insertion/deletion;
- positioned root blocks;
- simple built-in plugin blocks;
- compatibility table, columns, and slide fixtures;
- controlled consumer rendering;
- undo/redo, history cursor movement, fixture replacement, and mirrored updates;
- row DOM identity across selection-only changes.

### Phase verification

- All package tests pass.
- All active app tests pass.
- Controlled consumer typecheck/tests pass.
- Ordinary connected rows no longer render through `renderRootBlockNodes`.
- Structural compatibility renderers are named and isolated.

## Phase 6: Add Per-Block Drag Status Subscriptions

### Refactor reorder status publication

Keep the current pointer lifecycle and DOM row registry in `useBlockReorder`, but publish status
through a stable external store owned by the reorder integration.

The store should cache a snapshot per block id and notify subscribers when:

- a drag root starts/stops;
- membership in the dragged subtree changes;
- the matching block drop indicator changes;
- the matching table-cell block target changes.

Unchanged block snapshot getters must return their previous objects. Pointer movement between two
targets should affect the old indicator row, new indicator row, and any genuinely changed dragged
rows only.

### Connect rows

Connected rows subscribe by block id. Compatibility renderers may consume a broad status adapter
until their topology moves in Workstream 6, but ordinary rows must not read changing drag context.

Keep `registerRow` and `startBlockDragFromHandle` stable on the controller. Do not move DOM refs or
pointer events into Zustand.

### Drag tests

Add tests for:

- pointer-down without threshold crossing;
- drag start and cancellation;
- drag root/subtree classes;
- moving the drop indicator between rows;
- clearing status after drop;
- latest command dispatch after document changes during a gesture;
- bounded render events for unaffected ordinary rows.

### Phase verification

- Reorder unit/package tests pass.
- Relevant app drag/drop tests pass.
- Render instrumentation confirms unaffected ordinary rows do not rerender during indicator moves.

## Phase 7: Fanout Verification And Cleanup

### Add focused render-fanout assertions

Extend the existing test-only instrumentation so events include editor id if needed to distinguish
the synchronized panels. Preserve the public/test-only restore API.

Add focused tests that load fixtures, wait for rendering to settle, clear counters, perform one
action, and inspect only post-action events.

Required cases:

1. `many-blocks` caret move within one block.
2. `many-blocks` caret move from one block to another.
3. `many-blocks` single-block text insertion with mirrored editor update.
4. `many-nested-rows` selection change on a deep child.
5. One inline annotation/footnote data change proving unrelated rows remain stable.
6. One block-local poll or attachment UI update.

Assertions should name expected block ids where deterministic. Any extra row allowance must have a
specific dependency reason, such as changed previous-block length. Do not use a percentage-only
bound.

Record elapsed time as supporting data if useful, but do not make the skipped `<50ms` test the only
proof. Leave final timing budgets and the broad performance suite to Workstream 7.

### Remove connected broad plumbing

After tests prove the new path:

- stop selecting/passing broad document-body props from `StoreBlockRichTextEditor` when the shell
  no longer needs them;
- remove connected-only uses of `renderTree` and `RenderBlockContext`;
- remove temporary selector adapters and duplicate snapshot builders;
- keep the compatibility body private and clearly delimited;
- retain public controlled props and behavior;
- keep Workstream 5/6 TODOs specific and adjacent to the compatibility boundaries they describe.

Do not perform unrelated `BlockRichTextEditor.tsx` refactors in this cleanup.

### Required verification

Run:

```sh
pnpm --filter @umkehr/block-editor build
pnpm --filter @umkehr/block-editor test
pnpm --filter @umkehr/block-editor typecheck
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/editorStore.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/documentFixtures.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/typingPerf.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text build
pnpm run typecheck:examples
```

Also run the controlled `app-block-notes` consumer typecheck or its current equivalent.

Use the exact Vitest invocation shown above. Do not add an extra `--` before `run` or the file path.

### Manual smoke checks

In both connected editors:

- type, delete, split, and join ordinary blocks;
- move the caret with mouse and arrow keys;
- move across block boundaries;
- create cross-block and multi-selections;
- select and drag blocks, including nested subtrees;
- undo/redo and move the history cursor;
- load `many-blocks`, `many-nested-rows`, and positioned fixtures;
- exercise images, code, polls, links, popovers, and footnotes;
- smoke test table, columns/card, and slide compatibility fixtures;
- verify focus and selection restoration after mirrored updates.

In a controlled consumer:

- render and edit ordinary blocks;
- move selection;
- confirm compatibility plugin rendering remains functional.

### Documentation

Create `.tasks/061gf-zustand-workstream-4/implementation-log.md` during implementation. Record:

- phase start/completion;
- final package/adapter type names;
- which built-in renderers use connected versus compatibility paths;
- measured fanout for required tests;
- verification commands and results;
- bugs found and behavioral decisions;
- explicit handoff items for Workstreams 5-7.

Keep long future design discussion in `research.md`; keep the implementation log factual.

## Completion Criteria

Workstream 4 is complete only when:

- connected ordinary rows recurse by id and subscribe independently;
- cached root/block snapshots retain identity for unchanged data;
- no connected ordinary row subscribes to full state, full primary selection, full attachment or
  annotation maps, or a changing mega-context;
- selection-only fanout is bounded by affected row ids in large flat and deep fixtures;
- text-edit fanout is bounded and includes only the local/mirrored edits plus documented dependent
  rows;
- package-local drag status wakes only affected ordinary rows;
- ordinary/simple plugin renderers use the connected path;
- structural compatibility rendering is explicit and covered;
- the controlled public editor remains functional;
- all required automated checks pass;
- manual focus, selection, editing, drag, and compatibility checks pass;
- the implementation log records final behavior and remaining work.

## Deferred Work

Leave these for their assigned workstreams:

- annotation cards, footnotes, floating destinations, and annotation body blocks subscribing by
  annotation/body id (Workstream 5);
- table row/cell id recursion and column/card/slide structural topology conversion (Workstream 6);
- the complete fanout/performance matrix, final render budgets, and revival/replacement of the
  skipped `<50ms` test (Workstream 7);
- removal or further reduction of the controlled compatibility render path and stale broad helpers
  after all connected renderer conversions (Workstream 8);
- a new public dependency-declaration API for arbitrary third-party renderer whole-document reads,
  unless implementation proves it is required to complete the built-in connected path.
