# Research: Real Per-Block Zustand Subscriptions

Last updated: 2026-07-15.

## Scope

This document investigates Workstream 4 from `.tasks/05ebj-zustand/further-work.md`: replace the
connected editor's object-recursive render path with id recursion and equality-aware per-block
subscriptions.

Workstreams 1-3 already provide the required foundations:

- `BlockDocumentView` preserves identities for unchanged formatted blocks, character-id arrays,
  topology arrays, annotations, and ordered-list numbers.
- `EditorOverlayView` preserves unchanged per-block selection and block-level decorations.
- The example store owns authoritative `documentViews`, `overlayViews`, live overlay inputs, and
  per-block poll/slide UI.
- `BlockEditorController` is stable and late-binds row actions to current editor state.
- `BlockReorderStatus` is separate from stable row registration and drag-start actions.

This workstream should deliver independently subscribed document rows for the Zustand-connected
example. It should not absorb annotation-card subscriptions (Workstream 5), table and column/card
id topology (Workstream 6), or the complete performance test matrix (Workstream 7).

## Current Rendering Path

### The store data is ready, but React still consumes it broadly

`examples/block-rich-text/src/StoreBlockRichTextEditor.tsx` selects the complete replica,
document view, overlay view, per-block UI object, and attachment map. It packages the changing
views into `hostRuntime` and passes them to `BlockRichTextEditor`.

Inside `packages/block-editor/src/BlockRichTextEditor.tsx`, a selection-only update therefore still
rerenders the editor shell. The document body then calls `renderRootBlockNodes(renderTree,
context)` with a newly constructed `RenderBlockContext`. Every recursive `BlockNode` receives that
changing context and is revisited.

The keyed `BlockNode` boundary is useful for preserving component instances, but it is not a
render-isolation boundary:

- it is not memoized;
- it receives a `RenderTreeNode`, not a block id;
- it receives the entire changing render context;
- recursion happens through `node.children` object arrays;
- plugin render services close over the same broad context.

Adding `memo(BlockNode)` alone would not help because the `context` prop changes on every shell
render.

### `RenderBlockContext` mixes four different lifetimes

The current context combines:

1. Stable actions from `BlockEditorController`.
2. Stable or identity-reused document data such as the registry, block snapshots, char ids, and
   annotation maps.
3. Changing editor-wide values such as primary selection, multiple-selection state, drag status,
   and the CRDT state object.
4. Imperative local refs used for focus and DOM selection restoration.

The first and fourth groups are already safe to distribute through stable context/ref objects.
The second and third groups must be selected by id rather than passed through the recursive tree.

### `EditableBlock` still has hidden fanout inputs

`renderEditableBlock` currently computes row inputs from broad collections and creates many fresh
callback closures. Important inputs include:

- the formatted block;
- the complete CRDT state;
- previous and next blocks found with `blocks.findIndex`;
- block length and previous-block length recomputed from state;
- char ids and list number;
- the complete visible-block, popover-text, and footnote-number collections;
- the global primary selection and multiple-selection flag;
- this block's two decoration entries;
- drag subtree, drag root, and drop-target state;
- attachments through the plugin render context;
- poll/slide/orphan UI through controller getters.

The fresh callbacks are not inherently a problem if they are created inside an independently
subscribed row. They are a problem when created by a broad parent and passed to a memoized child.

The global selection and CRDT state require special treatment. A selector that includes either
reference will still wake every row on selection or document updates. An equality function that
merely ignores them would leave rows holding stale render data and would obscure correctness.

## Existing Identity Guarantees

The derived views already provide most selector roots needed by this workstream:

- `documentView.blocksById.get(blockId)` is reused for unchanged blocks.
- `documentView.childIdsByBlockId.get(blockId)` is reused when that parent's children do not
  change.
- `documentView.orderedRootIds` is reused when root topology does not change.
- `documentView.charIdsByBlock.get(blockId)` is reused for unchanged block text.
- `documentView.orderedListNumbers.get(blockId)` is a stable primitive.
- `overlayView.decorationsByBlock.get(blockId)` reuses unchanged decoration entries.
- `overlayView.blockLevelDecorationsByBlock.get(blockId)` has the same intended reuse behavior.
- `perBlockUi` preserves the other UI maps when one map changes, and entries are primitive or
  identity-preserved objects.

Package tests cover selection-only document reuse, unchanged block/topology reuse after a text
edit, annotation isolation, and topology entry reuse. Store tests cover view isolation across
selection and mirrored text edits.

Missing selector-ready data:

- previous/next editable block id and length;
- a block-local selection projection;
- attachment lookup scoped to the block that uses it;
- block-local drag/drop status;
- a stable root/positioned-child description that does not require the object render tree;
- a narrow way for package rendering code to subscribe to the example-owned vanilla store.

## Recommended Boundary

### Keep Zustand in the example and add a store-agnostic subscription adapter

Do not add Zustand to `@umkehr/block-editor`. Extend the connected host boundary with a small
external-store adapter backed by the example's vanilla store. The package can consume it through
`useSyncExternalStore` (or `useSyncExternalStoreWithSelector` if the shim is made a package
dependency), while the controlled editor continues to use the existing broad render path.

Conceptually:

```ts
type BlockEditorConnectedStore = {
    subscribe(listener: () => void): () => void;
    getRootSnapshot(): BlockEditorRootSnapshot;
    getBlockSnapshot(blockId: string): BlockEditorBlockSnapshot | null;
};
```

The example adapter should read `store.getState()` at call time and capture only `editorId` and the
store API. The adapter object and its methods must remain stable for the editor's lifetime.

Prefer cached, identity-preserved snapshot objects over a selector that returns a new object
literal on every notification. There are two viable implementations:

1. Store `rootRenderSnapshots` and `blockRenderSnapshotsById` in `editorStore.ts`, rebuilding them
   with previous-entry reuse whenever document/overlay/UI state changes.
2. Use `useSyncExternalStoreWithSelector` directly against the store snapshot with a deliberate
   shallow equality function.

The first option is recommended. It makes referential stability testable outside React, keeps row
components simple, and prevents equality functions from accidentally hiding a changed dependency.
It also gives attachment and other store-owned data one explicit place to join the
document/overlay view. Package-local drag status should remain a separate subscription.

### Use separate connected and compatibility document bodies

Keep one editor shell and stable controller provider, but choose the document-body implementation
at a component boundary:

- `CompatibilityBlockDocument` retains the current `renderTree`/`RenderBlockContext` path for
  controlled package consumers.
- `ConnectedBlockDocument` renders from subscribed root ids and creates `ConnectedBlockNode`
  components keyed only by `blockId`.

The connected body must be mounted under `BlockEditorControllerContext.Provider` so rows can call
`useBlockEditorController()` without receiving action props. The mode decision should happen once
at the document-body boundary, not through conditional hooks inside one row component.

This preserves the public controlled API while making the broad fallback explicit. Workstream 8
can later reduce or remove its duplication.

## Proposed Snapshots

### Root snapshot

The root subscriber needs only data that changes document placement:

```ts
type BlockEditorRootSnapshot = {
    orderedRootIds: readonly string[];
};
```

Positioned roots should still be rendered in the positioned layer. Rather than selecting the
whole render tree, each node snapshot should include its own stable positioning classification
and computed positioning inputs. The root can partition ids by those primitive values, or the
root snapshot can contain identity-reused `linearRootIds` and positioned-root descriptors.

The latter is preferable because it preserves current sibling-index behavior from
`partitionPositionedChildren` and keeps root placement derivation out of React.

### Per-block snapshot

A core row snapshot should contain only values that can change that row's output:

```ts
type BlockEditorBlockSnapshot = {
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

type BlockEditorBlockDragSnapshot = {
    isDragging: boolean;
    isDraggingRoot: boolean;
    dropTarget: DropTarget | null;
};
```

Registry, inline renderer arrays, render-feature sets, user id, rainbow mode, stable annotation
actions, and imperative restore refs can be supplied by separate stable or narrowly subscribed
contexts. Do not put a changing object into such a context merely to reduce the snapshot type.

`inlineAnnotationData` should contain only popover text and footnote numbers for annotation ids
referenced by that block's formatted runs. Likewise, `referencedBlockVisibility` should contain
only the visibility of block-link targets referenced by that row. Passing the complete annotation
maps or `visibleBlockIdSet` would make an unrelated annotation/topology update wake every row.

Some nominally global inputs legitimately invalidate many rows. Toggling rainbow ids is one
example. A registry replacement is effectively an editor remount/rebuild. Those cases do not need
artificial per-row isolation.

### Selection projection

Do not place `overlayView.primaryResolvedSelection` directly in every row snapshot. Make
`RichTextEditableSurface.selection` optional and select the primary selection only for blocks it
can affect:

- the caret block;
- range anchor and focus blocks;
- the focused block for registered plugin selection types when the selection plugin exposes one;
- the old active block as the selection moves, so pending DOM/math state can clear.

Middle blocks in a cross-block range are represented by per-block decorations; they do not need
the changing full range object. This matches the current inline `selectionIntersectsChunk`
behavior, which only examines endpoints within the current block.

`hasMultipleSelections` can remain a primitive snapshot field initially. It changes far less
often than caret position and genuinely affects keyboard handling. It may fan out once when
entering or leaving multi-selection mode, which is acceptable.

### Remove the full CRDT state from core row equality

The full `CachedState` reference changes for every document edit and cannot be part of a targeted
row snapshot. Core editable rendering should consume the formatted block, char ids, derived maps,
and stable controller actions instead.

The current inline render context exposes `state`, but the built-in inline renderers do not appear
to need broad state for their render-time decoration/replacement behavior. Keep command handlers
late-bound through the controller. If a custom inline renderer truly reads unrelated document
state during rendering, that renderer is incompatible with strict per-block invalidation unless it
declares an additional dependency. For this workstream, document that limitation rather than
silently passing a changing state reference to all rows.

Plugin block renderers still receive a broad stateful render context. Simple built-in renderers
(paragraph-like blocks, images, code, polls, and other renderers whose output is described by the
node snapshot) can use the connected row services. Table and column/card renderers should remain
behind a clearly named compatibility renderer until Workstream 6 converts their child topology.
Slide rendering needs focused treatment because it reads sibling/child style and UI state; it can
either receive explicit derived snapshot fields now or remain on the compatibility branch with a
test documenting the temporary fanout.

## Drag And Drop

`useBlockReorder` currently keeps status in React state. Its actions are stable, but its status is
not visible to the example store. Passing `BlockReorderStatus` through context would wake every
row on every drag update.

Recommended approach:

1. Keep row DOM refs, pending pointer gesture refs, and hit testing inside `useBlockReorder`.
2. Expose status through a tiny external-store interface owned by the hook.
3. Let a row subscribe to a derived status containing only `isDragging`, `isDraggingRoot`, and a
   matching drop target for its block id.
4. Ensure unchanged row-status objects are reused as the pointer moves.

The table-cell drag target should use the same mechanism. It is local package UI state and does
not need to be copied into the example's persistent Zustand state.

This is still a real per-block subscription even though the source is a package-local external
store rather than Zustand. The authoritative document and overlay data remain in Zustand.

## Id Recursion And Plugins

`ConnectedBlockNode` should accept only `blockId` plus stable runtime/context references. It should:

1. Subscribe to its `BlockEditorBlockSnapshot`.
2. Look up the renderer from the stable registry.
3. Render the editable row from the snapshot.
4. Recurse by rendering `ConnectedBlockNode` for each subscribed child id.

Do not reconstruct `RenderTreeNode` recursively for the connected core path. If a compatibility
plugin requires the old node object, build the smallest adapter subtree at that boundary and label
it as compatibility behavior. Avoid allowing that subtree to become the default path again.

Relative-depth rendering currently clones entire node subtrees through `withRelativeDepth`.
Connected render services should instead pass a numeric `baseDepth` to child nodes and compute
display depth from the subscribed block depth. Table/column/slide conversions can adopt that API in
Workstream 6.

## Suggested Implementation Phases

### Phase 1: Define and test selector snapshots

- Add pure root and per-block snapshot builders near the editor view/store boundary.
- Add previous-snapshot reuse by block id.
- Add stable previous/next editable topology data rather than scanning `blocks` in every row.
- Add block-local selection projection.
- Add tests for selection-only, text edit, topology edit, per-block UI, attachment, and unrelated
  annotation changes.

### Phase 2: Add the connected-store adapter

- Extend `BlockEditorHostRuntime` with a stable subscription adapter.
- Back it with the existing vanilla Zustand store and captured `editorId`.
- Keep current snapshot fields temporarily for the shell, toolbar, and compatibility body.
- Verify the adapter and controller objects remain stable across selection and text edits.

### Phase 3: Extract a core editable row boundary

- Refactor `EditableBlock` to accept a block snapshot and stable controller/context services.
- Make selection optional/block-local.
- Remove the full state and global map props from its equality surface.
- Move row-specific command closures inside the subscribed component.
- Preserve `RichTextEditableSurface`'s imperative DOM replacement and restore behavior.

### Phase 4: Render roots and ordinary children by id

- Add `ConnectedBlockDocument` and `ConnectedBlockNode`.
- Subscribe root placement separately from each node.
- Preserve positioned-root layout and keyed DOM structure.
- Route ordinary and simple plugin blocks through the connected path.
- Isolate incompatible structural plugin renderers behind the compatibility adapter.

### Phase 5: Add block-local drag subscriptions

- Convert reorder status to a subscribable package-local source.
- Subscribe only dragged subtree rows, drag root, old/new indicator rows, and affected table-cell
  targets.
- Keep stable register/start actions on `BlockEditorController`.

### Phase 6: Verify behavior and fanout

- Add focused fanout assertions now, even though Workstream 7 will broaden the matrix.
- On `many-blocks`, a caret move within one block should not render every editable block/surface.
- A text edit should render the edited row in each synchronized editor plus only structurally or
  decoratively affected rows.
- On `many-nested-rows`, changing a deep child selection should not render unrelated siblings.
- Exercise typing, arrow movement, cross-block range selection, multi-selection, block selection,
  drag/drop, undo/redo, images, polls, code blocks, positioned blocks, and slide mode.

## Test Guidance

The existing instrumentation records `editable-block` and `editable-surface` renders. Extend tests
to reset counters after fixture load and assert both total count and exact affected block ids where
the result is deterministic.

Avoid using only the skipped `<50ms` test as the acceptance criterion. jsdom timing is noisy and a
fast full-tree render can still regress with a larger fixture. Render fanout is the primary proof;
elapsed time is a secondary guard.

Initial practical bounds can be conservative:

- single-block caret movement: no more than the old and new selection-bearing rows per editor;
- single-block typing: edited rows in the local and mirrored editors, plus a small documented
  allowance for neighbor/topology effects;
- deep nested selection: no unrelated sibling surfaces.

Workstream 7 should tighten these bounds and revive or replace the skipped timing test.

Use the corrected targeted command shape:

```sh
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
```

## Risks

- Treating an equality function as a substitute for a complete snapshot can retain stale state in
  a row. Snapshot fields must describe every render dependency.
- The public plugin render context currently permits arbitrary whole-document reads. Strict
  invalidation cannot infer those dependencies. Compatibility isolation or an explicit dependency
  API is required.
- A global context containing primary selection, state, attachments, annotation maps, or drag
  status would reintroduce fanout even if the row also subscribes to Zustand.
- Focus restoration is sensitive to unmount/remount and stale selection values. Preserve keyed row
  identity and the existing imperative refs.
- Positioning depends on sibling order as well as block style. A per-node positioned flag alone is
  insufficient unless sibling index is also derived correctly.
- Previous/next editable navigation follows the flattened visible block order, not merely sibling
  topology. Derive it once and test nested, table, and hidden annotation-body cases.
- Synchronized edits update both editors. Fanout tests must count editor id as well as block id to
  distinguish the expected mirrored row from unrelated rows.

## Open Questions

1. **Custom plugin dependency contract:** Is it acceptable for the first connected path to classify
   block renderers as targeted or compatibility renderers, or must every third-party renderer be
   targeted immediately? Recommendation: explicitly isolate incompatible renderers now and design
   an id/snapshot dependency API in Workstream 6.

2. **Slide renderer scope:** Should slides be converted in this workstream because per-block slide
   UI is already store-owned, or grouped with table/columns topology in Workstream 6? Recommendation:
   target deck/orphan UI where it is straightforward, but defer renderer-owned child topology and
   document-wide style reads to Workstream 6.

3. **Snapshot location:** Should reusable block snapshots live in package `editorView.ts` or only in
   the example store? Recommendation: define store-agnostic snapshot types/builders in the package
   and store the authoritative cached instances in the example. This keeps Zustand example-local
   while making the rendering contract testable and reusable.

4. **Custom inline renderer state:** Can the public inline render context's `state` field be treated
   as compatibility-only for connected rows, or do current external consumers rely on arbitrary
   state reads during render? A repository search found no built-in inline renderer requiring it,
   but external usage cannot be proven locally.
    - there are no external consumers, so you're good to go

5. **Fanout allowance:** What exact extra rows are acceptable after a text edit that changes block
   length and caret position? Recommendation: start by asserting the exact edited block ids in both
   editors and require every additional render to be named in the test with a reason; do not adopt a
   loose percentage-based bound.

## Verification Checklist

During implementation, run:

```sh
pnpm --filter @umkehr/block-editor build
pnpm --filter @umkehr/block-editor test
pnpm --filter @umkehr/block-editor typecheck
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/editorStore.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text build
pnpm run typecheck:examples
```

Manual verification should cover both connected editors and at least one controlled consumer so
the compatibility path is not accidentally broken.
