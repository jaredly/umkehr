# Research: Table And Column/Card Topology

Last updated: 2026-07-17.

## Scope

This document investigates Workstream 6 from `.tasks/05ebj-zustand/further-work.md`: move the
built-in table and columns/card renderers from broad object subtrees to id-topology rendering with
narrow subscriptions.

Workstreams 1-5 already provide the required foundation:

- `BlockDocumentView` preserves identities for formatted blocks, root ids, and each block's
  `childIdsByBlockId` entry.
- The example Zustand store caches identity-preserved connected root, block, and annotation
  snapshots.
- `ConnectedBlockNode` subscribes by block id and recurses through stable child-id arrays.
- Stable controller and annotation services late-bind current editor state and actions.
- A package-local drag store publishes identity-preserved status by block id.
- Main document rows and annotation bodies have bounded render-fanout tests.

This workstream should convert the built-in `table` and `columns` renderers. It should not convert
polls or slides, define a general dependency system for arbitrary third-party renderers, complete
the full Workstream 7 timing matrix, or remove the controlled compatibility path.

## Current Rendering Path

### Tables and columns are explicitly compatibility renderers

`packages/block-editor/src/connectedEditorView.ts` permits a small set of built-in renderers on
the connected path. Every registered renderer outside that set is classified by
`usesCompatibilityRenderer`. `table` and `columns` are not in the connected set.

Each affected `BlockEditorDocumentBlockSnapshot` therefore retains both:

- the complete `BlockDocumentView` in `compatibilityDocumentView`;
- the complete `EditorOverlayView` in `compatibilityOverlayView`.

Those references participate in `blockSnapshotsEqual`. A selection-only overlay update replaces
the structural root snapshot, while any document edit replaces its document-view dependency.
`ConnectedBlockNode` then finds the old-style `RenderTreeNode` and invokes `renderBlockNode` with
the broad current context. The table or board and its complete object subtree are revisited.

Drag updates have the same deliberate fallback. `useBlockEditorDragSnapshot` receives
`compatibility: true`, so every drag-store version change invalidates the structural root rather
than only the dragged and indicated blocks.

This behavior preserved correctness during Workstream 4, but it is exactly the broad fanout that
Workstream 6 needs to remove.

### The generic connected helper is not yet sufficient

`connectedPluginBlockRenderContext` already implements `renderChildren`,
`renderChildrenAtRelativeDepth`, and `renderNodeAtRelativeDepth` by child id. This is enough for a
renderer that treats its children uniformly and delegates each complete child to
`ConnectedBlockNode`.

The table and columns renderers instead inspect `node.children` themselves:

- the table computes its column count from every row's child objects;
- it distinguishes ordinary rows from nested table rows;
- it maps cells by column index and synthesizes missing-cell controls;
- it reads row and cell decorations while constructing wrapper class names;
- card columns distinguish columns, cards, and card-body children by tree position;
- both renderers register and decorate wrappers that are outside the ordinary `.blockRow`.

The connected path currently gives a plugin an intentionally shallow node with `children: []`.
Simply removing `table` and `columns` from the compatibility classification would therefore
render empty structures. Reconstructing a fresh object subtree from the store would restore the
same parent-owned rendering and stale-data risks under a different name.

## Existing Topology And Identity Guarantees

### The document topology already represents both structures

Tables and columns do not need a second CRDT topology model. They are ordinary nested blocks in
`BlockDocumentView`:

- a table's direct child ids are row ids;
- an ordinary row's direct child ids are cell ids;
- a cell's child ids are nested content ids;
- a direct table child whose own type is `table` is a nested/interstitial table row;
- a columns board's direct child ids are column ids;
- a column's child ids are card ids in card mode, or ordinary nested blocks in block mode;
- a card's child ids are its body blocks.

`indexedTopologyFromRenderTree` already reuses each unchanged `childIdsByBlockId` array.
`buildBlockEditorConnectedView` copies that stable reference into every document block snapshot.
No Zustand schema change is required merely to expose row, cell, column, or card ids.

The important point is that `column`, `card`, `row`, and `cell` are positional roles, not distinct
block metadata types. Renderer-specific components must interpret an id relative to its owning
table or board rather than add artificial CRDT block types.

### Per-block snapshots already contain most wrapper inputs

A `BlockEditorDocumentBlockSnapshot` already supplies:

- the formatted block and stable child ids;
- the block-local primary selection projection;
- the block-level selection decoration;
- inline selection decorations and editable-surface inputs;
- stable controller-facing data for editing the row header, cell, column, or card title;
- projected inline annotation/link data;
- block-local drag data through the separate drag store.

This is enough for most table and board wrappers. Table-wide derived data should be added only
where it prevents repeated scans or gives an explicit equality boundary.

## Table Semantics To Preserve

`packages/block-editor/src/plugins/tableRenderer.tsx` has more behavior than a visual grid. The
connected implementation must retain all of these cases:

- the table title is an editable block;
- column count is the maximum ordinary-row cell count, with a minimum of one;
- sparse rows render missing-cell buttons up to that maximum;
- row and column insertion controls retain their existing indices and adjacent-row ids;
- row headers remain editable with the table-row-header variant;
- direct nested table rows render as interstitial rows and do not contribute to column count;
- cells may contain their own nested document children or nested tables;
- caret/range selection inside a cell marks the active cell;
- `table-cells` selection decorates every selected cell and its focus cell;
- border selection, rectangle extension, cell/column/rectangle drag, block-to-cell drag, clipboard,
  undo/redo, keyboard navigation, and missing-cell creation keep their current behavior.

Two fanout cases are inherently broader and should be treated as legitimate:

1. If a row topology change increases or decreases the table-wide maximum column count, every
   ordinary row's rendered slot count changes.
2. A rectangular `table-cells` selection must update every cell whose selected/focus decoration
   changed, not just the anchor and focus cells.

A text edit inside one cell, a caret move inside one cell, or a move between two cells does not
legitimately require every table row and cell surface to rerender.

## Columns/Card Semantics To Preserve

`packages/block-editor/src/plugins/columnsRenderer.tsx` supports two distinct layouts:

- In `blocks` mode, each board child is a normal nested subtree rendered at a relative depth.
- In `cards` mode, board children are columns, column children are cards, and card children are
  ordinary nested content.

The connected implementation must preserve:

- editable board, column, and card titles;
- relative-depth behavior for nested content;
- column/card row registration and drag handles;
- block selection styling on cards;
- dragged-subtree, drag-root, and before/after drop styling on column/card wrappers;
- moves between columns, moves within a column, column reorder, and drops into empty columns;
- the distinction between appending to a column and nesting under a card.

Changing one card's text should not rerender sibling cards or other columns. Moving a card should
replace the child-id arrays for the source and destination columns and rerender those topology
containers, while unchanged cards remain mounted and independently subscribed.

## Recommended Architecture

### Add a package-internal connected structural runtime

Keep the public `BlockEditorBlockRenderer` and `BlockEditorBlockRenderServices` contracts working
as they do today. The smaller and safer boundary is an internal connected structural runtime,
parallel to the connected row and annotation runtimes.

The runtime should expose stable references to:

- the `BlockEditorConnectedStore`;
- the block drag store;
- a late-bound getter for the current block render/controller services;
- an id-based way to render an existing `ConnectedBlockNode` at normal or relative depth.

The built-in renderer entry points can choose between two component branches:

```tsx
return connectedRuntime
    ? <ConnectedTableBlock tableId={node.id} depth={node.block.depth} />
    : <CompatibilityTableBlock node={node} context={context} />;
```

The same shape applies to columns. The hook that reads the runtime belongs inside the returned
React component, not directly inside the registry renderer callback.

This avoids expanding a public plugin API around unfinished dependency semantics. Controlled
consumers and custom `children: 'renderer'` plugins retain the object-based branch. A future API
can expose connected topology to third-party renderers deliberately rather than making getters
that do not actually subscribe.

### Subscribe at each structural ownership boundary

Recommended table boundaries:

```tsx
<ConnectedTableBlock tableId />        // table snapshot: row ids, title, column count inputs
<ConnectedTableRow tableId rowId />    // row snapshot: cell ids, row decoration/drag status
<ConnectedTableCell tableId rowId cellId columnIndex />
<ConnectedBlockNode blockId={cellId} />
```

Recommended card-board boundaries:

```tsx
<ConnectedColumnsBoard boardId />      // board snapshot: column ids and display mode
<ConnectedColumnsColumn columnId />    // column snapshot: card/block ids and drag status
<ConnectedColumnsCard cardId />        // card snapshot: body ids, decoration, drag status
<ConnectedBlockNode blockId={bodyId} />
```

Components should receive ids and stable runtime references, not a changing plugin context or
formatted node object. Each component should be memoized, and recursion should always pass
through the memoized exported constant rather than the inner named function.

An editable row that also needs a structural wrapper may result in two subscribers for the same
block id. That is acceptable initially if both consume the same cached snapshot and only one
editable primitive is rendered. Prefer a small internal `ConnectedEditableBlock` helper over
duplicating the full `ConnectedBlockNode` renderer inside every cell/header.

### Derive table layout outside broad React scans

There are two viable places to compute table column count:

1. In `ConnectedTableBlock`, from subscribed row-id and row-child-id snapshots.
2. In the pure connected-view builder as an identity-preserved table topology snapshot.

The second option is recommended. A table-specific snapshot can contain:

```ts
type BlockEditorTableTopologySnapshot = {
    rowIds: readonly string[];
    columnCount: number;
};
```

Rows can continue to use their normal `childIds`. This makes the legitimate table-wide dependency
explicit and prevents React from imperatively reading several store entries without subscribing
to them. Reuse the table topology object when row ids and column count are unchanged.

A separate map is optional; it may also be a `tableTopology` field on table block snapshots. Do
not add cell objects or complete row snapshots to the table snapshot, because that would make a
cell edit invalidate the table owner.

Columns need no comparable aggregate field: the board metadata supplies display mode and ordinary
per-block `childIds` supply every ownership list.

### Keep actions late-bound

Structural components must not capture the current `CachedState`, selection, or changing plugin
context as render dependencies. Event handlers should call the existing stable controller/table
services, which resolve current state and selection at event time.

The compatibility `BlockEditorTableRenderServices` includes both read and command methods. For
the connected branch:

- command and DOM hit-testing methods can be late-bound through stable services;
- render-time selection/decorations should come from subscribed block snapshots;
- `currentSelection()` is appropriate inside an event handler, but not as a global render input;
- `rowsForTable` and `cellsForRow` should not drive React rendering when stable connected topology
  is already available.

This distinction prevents a current-service getter from becoming an accidental broad selector.

## Selection And Drag State

### Project table selection to cells and rows

The existing overlay already produces block-level decorations through the registered table
selection plugin. Cell components should subscribe to their own decoration entry. Row components
should do the same for row-level block selection styling.

The current renderer also computes one `selectedCellId` from the global current selection. Avoid
placing that changing id in the table root's props, because it would revisit the whole table.
Instead derive an `active`/`dragCandidate` primitive in each cell snapshot, or define it from that
cell's block-local selection projection. Add a focused derived-view test for both caret/range and
`table-cells` selection before relying on the latter equivalence.

### Reuse the block drag store for rows, columns, cards, and cells

The existing block drag store already publishes `isDragging`, `isDraggingRoot`, and a matching
drop target per block id. Connected row/column/card wrappers should subscribe with
`compatibility: false`.

Table-local `cellDrag` and `cellSelectionDrag` currently live in `TableBlock`. If their local
state causes the table component to revisit every row on pointer movement, either:

- keep the state at the table owner but pass identity-stable, row-local projections to memoized
  row/cell children; or
- add a small table-local external store with snapshots by row/cell id.

Start with memoized projections because it is less machinery. Move to an external store only if
render instrumentation shows pointer movement still fans out. This ephemeral UI state should not
be copied into the example Zustand document store.

## Public Compatibility

The controlled `BlockRichTextEditor` path must continue to invoke table and columns renderers with
complete `BlockEditorRenderedBlockNode` objects. The connected branch is an optimization selected
only when the internal runtime exists.

Unknown or custom structural renderers should remain compatibility renderers in this workstream.
Removing `table` and `columns` from `usesCompatibilityRenderer` should be explicit and limited to
the built-in renderer identities/types after their connected branches are tested. Do not broadly
whitelist every `children: 'renderer'` plugin.

This also means public mocks and plugin tests do not need to implement new subscription methods.
Compatibility behavior should remain covered by existing package tests and at least one controlled
consumer/typecheck.

## Test Strategy

### Pure connected-view tests

Extend `packages/block-editor/src/connectedEditorView.test.ts` with fixtures for table and card
topology. Assert:

- a cell text edit reuses table topology, row ids, sibling rows, and sibling cells;
- adding/removing a cell changes only its row topology unless maximum column count changes;
- changing maximum column count replaces the table topology snapshot;
- moving a card changes the source/destination column snapshots but reuses unrelated columns and
  card snapshots;
- selection changes replace only cells/rows whose decorations or active state changed;
- table and columns snapshots no longer retain compatibility document/overlay views.

### React fanout tests

Use `large-table` for table coverage and add or expand a larger generated card-board fixture if the
current three-column board is too small to expose fanout. Recommended assertions:

1. Moving a caret within one table cell rerenders only that editable surface.
2. Moving between cells rerenders the old/new affected cells, not all 35 cell surfaces.
3. Editing one cell rerenders that cell, its mirrored remote cell, and any genuine navigation
   dependent rows, not the complete table.
4. Selecting a rectangle rerenders exactly or proportionally to cells whose decorations change.
5. Editing one card title leaves sibling card and other-column surfaces unchanged.
6. Moving a card updates source/destination column wrappers without rerendering unchanged card
   surfaces.

Current instrumentation records only `editable-block` and `editable-surface`. That is sufficient
to detect expensive content fanout, but not wrapper-only row/cell/column/card rerenders. Add a
test-only structural event kind or a separate structural instrumentation callback if exact wrapper
bounds are needed. Keep it test-only and keyed by structural role plus block id.

### Existing behavior coverage

The app suite already exercises large/sparse/nested tables, card rendering, row/cell selection,
clipboard, keyboard navigation, undo/redo, table and card drag/drop, empty columns, and conversion
between structural types. These tests are valuable regression coverage, but they do not prove
subscription isolation without the new fanout assertions.

## Suggested Implementation Phases

### Phase 1: Connected structural snapshot data

- Add identity-preserved table topology snapshots or equivalent explicit table fields.
- Add focused identity tests for table rows/cells and board columns/cards.
- Verify active-cell and table-decoration projections are selector-ready.

### Phase 2: Stable connected structural runtime

- Extract the existing connected row runtime into a package-internal module if necessary to avoid
  import cycles with plugin renderers.
- Expose stable store, drag-store, current-service, and id-render helpers.
- Keep the public plugin types unchanged.

### Phase 3: Connected columns/card renderer

- Convert board, column, and card ownership boundaries to id subscriptions.
- Preserve block/card display modes, relative depths, wrappers, and drag registration.
- Remove only `columns` from compatibility classification after behavior tests pass.

Columns are the simpler structural renderer and should validate the runtime shape before table
selection and cell-drag complexity is introduced.

### Phase 4: Connected table topology

- Convert table, row, and cell ownership boundaries to id subscriptions.
- Preserve sparse and nested-table behavior plus editable row headers.
- Route cell body children through `ConnectedBlockNode`.
- Remove only `table` from compatibility classification after topology tests pass.

### Phase 5: Narrow selection and drag invalidation

- Subscribe cell/row wrappers to their own selection-decoration snapshots.
- Subscribe structural wrappers to per-block drag snapshots.
- Project table-local cell drag state by affected row/cell if memoization alone is insufficient.

### Phase 6: Fanout and regression verification

- Add table and card editable-surface fanout assertions.
- Add structural wrapper instrumentation where needed.
- Run the full package/app behavior suites because structural selection and drag/drop have a large
  regression surface.
- Leave the skipped raw many-block timing test and the complete performance matrix to Workstream 7.

## Risks

- Reading several block snapshots imperatively during render without subscribing can produce stale
  table layout. Aggregate table topology should have one explicit subscribed snapshot.
- Passing `services.current()` or a newly created plugin context into memoized structural children
  recreates the broad invalidation path.
- A nested table can accidentally be rendered twice if it is treated as both an interstitial row
  and an ordinary cell child.
- Sparse rows depend on table-wide column count; over-isolating them can leave missing-cell slots
  stale.
- Table selection decoration can legitimately touch many cells. Tests must distinguish bounded
  affected-cell fanout from an incorrect constant two-cell expectation.
- Local cell-drag state updates on every pointer move. Without row/cell memoization or a narrow
  store, drag interaction can remain broad even after document topology is id-based.
- Column/card roles are structural positions. Persisting those roles as duplicated metadata risks
  divergence after moves.
- The connected renderer must retain stable keys and DOM nodes so contentEditable selection and
  pointer capture survive parent topology updates.
- Widening the public plugin context now would imply subscription guarantees for custom plugins
  that the package does not yet define.

## Open Questions

### Should connected topology become a public plugin API in this workstream?

Recommendation: no. Implement an internal runtime for the built-in table and columns renderers and
leave custom renderer opt-in for a later design. A useful public API needs declared render
dependencies or selector semantics, not only imperative `getBlock(id)` helpers.

### Where should table column count live?

Recommendation: derive and identity-reuse it in the pure connected-view builder. This makes the
table-wide dependency explicit and testable. Computing it in React would require a correct
multi-row subscription mechanism anyway.

### How exact should table-selection fanout bounds be?

Recommendation: assert the exact changed cell-id set for small deterministic selections, and use a
proportional bound for larger rectangles. The definition of done should be "affected cells and
rows only," not a fixed two-cell limit.

### Does table-local drag state need another external store immediately?

Recommendation: no. First split and memoize row/cell components with stable local projections.
Introduce a table-local external store only if structural instrumentation shows broad pointer-move
fanout.

### Should Workstream 6 convert polls and slides while touching structural runtime code?

Recommendation: no. They have different state and layout dependencies and remain explicitly on
the compatibility path. Converting them would broaden this workstream and make table/card fanout
harder to verify.

### What is the expected fanout when card movement changes two columns?

Recommendation: source and destination column topology containers may rerender, along with dragged
and drop-indicator wrappers. Card editable surfaces whose snapshots did not change should remain
mounted and should not rerender solely because their column's id list changed.

## Verification

Run at minimum:

```sh
pnpm --filter @umkehr/block-editor build
pnpm --filter @umkehr/block-editor test
pnpm --filter @umkehr/block-editor typecheck
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/documentFixtures.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text build
pnpm run typecheck:examples
```

Focused manual checks should cover sparse and nested tables, cell text and rectangular selection,
row/cell/block drag boundaries, card moves within and between columns, empty-column drops, column
reorder, and switching a columns board between block and card display.
