# Plan: Table And Column/Card Topology

Last updated: 2026-07-17.

## Goal

Move the built-in table and columns/card renderers from compatibility object subtrees to the
connected id-topology path established in Workstreams 4 and 5.

## Phase Status

- Phase 1: complete
- Phase 2: complete
- Phase 3: complete
- Phase 4: complete
- Phase 5: complete
- Phase 6: complete

At completion:

- a table subscribes to stable row ids and its table-wide column count;
- each table row subscribes to its own cell ids and row-level presentation state;
- each table cell subscribes to its own block, selection, decoration, and drag inputs;
- a columns board subscribes to column ids and display mode;
- each column subscribes to its own card/block ids and drag state;
- each card subscribes to its own editable and wrapper state and renders body children by id;
- unchanged cell, row, column, card, and nested block snapshots retain identity;
- a cell text edit or caret move does not rerender every table cell surface;
- a card title edit does not rerender sibling card surfaces;
- card moves update the source/destination topology without rerendering unchanged card surfaces;
- table rectangle selections rerender only cells/rows whose visual state changed;
- ordinary block drag updates wake only affected structural wrappers where practical;
- sparse rows, nested tables, cell selection, clipboard, keyboard navigation, and structural
  drag/drop retain current behavior;
- the public plugin renderer contract and controlled editor retain the object-based compatibility
  path;
- polls, slides, and custom structural renderers remain explicitly isolated compatibility cases;
- focused render instrumentation proves table and card fanout before Workstream 7 expands the
  complete performance matrix.

## Scope Decisions

- Keep Zustand in `examples/block-rich-text`; do not add it to `@umkehr/block-editor`.
- Reuse `BlockEditorConnectedStore`, `BlockEditorDocumentBlockSnapshot`, and the existing
  `useSyncExternalStore` block hook instead of creating a separate structural store.
- Add only the table-wide aggregate data that cannot be owned by one existing row snapshot.
- Represent row, cell, column, and card roles by their position under a table or board. Do not add
  duplicated CRDT metadata types for these roles.
- Derive and identity-reuse table column count in the pure connected-view builder.
- Add a package-internal connected structural runtime for built-in renderers.
- Keep `BlockEditorBlockRenderer`, `BlockEditorBlockRenderServices`, and controlled object-node
  rendering compatible. Do not expose an unfinished public connected plugin API.
- Convert columns/card rendering before tables to validate the runtime with the simpler topology.
- Keep commands, current state, selection reads used by events, and hit testing behind stable
  late-bound services.
- Drive render-time selection and decoration from connected snapshots, not
  `currentSelection()` calls in a broad parent.
- Reuse the existing package-local block drag store for row, cell, column, and card wrappers.
- Keep table-local pointer gesture state package-local. Start with memoized row/cell projections;
  add a table-local external store only if instrumentation proves it is necessary.
- Treat a table-wide maximum-column change and all cells touched by a rectangle selection as
  legitimate multi-row invalidations.
- Do not convert polls or slides, revive the general skipped timing test, complete the entire
  Workstream 7 matrix, or remove the controlled compatibility path here.

## Target Package Contracts

Names may be adjusted to fit the code, but preserve these subscription and identity boundaries.

### Table topology snapshot

Add table-wide aggregate data to the existing document block snapshot or an identity-preserved
map reachable through that snapshot:

```ts
export type BlockEditorTableTopologySnapshot = {
    rowIds: readonly string[];
    columnCount: number;
};
```

The preferred shape is a nullable `tableTopology` field on
`BlockEditorDocumentBlockSnapshot`. This lets `useConnectedBlockSnapshot(store, tableId)` remain
the only table-root subscription.

Requirements:

- `rowIds` is the exact existing `childIds` reference for the table block where possible;
- `columnCount` is at least one;
- column count is the maximum direct child count across ordinary rows;
- a direct child whose own block type is `table` is an interstitial nested-table row and does not
  contribute to column count;
- a cell text or mark edit reuses the table topology object;
- a row-local cell insertion/removal reuses the table topology if the maximum remains unchanged;
- adding, removing, or reordering a row replaces the row-id reference and topology object;
- changing the maximum column count replaces the topology object and legitimately updates every
  ordinary row's rendered slot count;
- non-table snapshots use one stable absence value;
- annotation body snapshots never carry table topology.

Do not put row snapshots, cell snapshots, complete formatted nodes, current selection, or drag
state into the table topology object.

### Existing per-block snapshots

Continue using each block's existing connected snapshot for:

- formatted runs, metadata, and style;
- stable `childIds` for row cells, column cards/blocks, card body blocks, and cell body blocks;
- block-local primary selection projection;
- inline and block-level selection decorations;
- editable surface data and neighbor navigation;
- projected annotation and link inputs;
- global rainbow mode as the existing intentional broad invalidator.

Add an explicit active-table-cell primitive only if focused tests prove that
`snapshot.selection !== null` plus `blockLevelDecoration` does not reproduce the current
`cellIdForSelection(currentSelection())` behavior for caret, text range, and `table-cells`
selection.

Do not include the complete `CachedState`, `EditorOverlayView`, or compatibility render tree in
table/columns snapshots after conversion.

### Connected structural runtime

Add an internal runtime shaped approximately as follows:

```ts
type BlockEditorConnectedStructuralRuntime = {
    store: BlockEditorConnectedStore;
    dragStore: BlockEditorDragStore;
    current(): BlockEditorBlockRenderContext<DefaultBlockEditorMeta>;
    renderNode(blockId: string, baseDepth?: number): ReactElement;
    renderEditable(
        blockId: string,
        options?: BlockEditorEditableBlockOptions,
        baseDepth?: number,
    ): ReactElement;
};
```

Exact methods may differ, but the runtime must satisfy these rules:

- the runtime object is stable for the connected store/editor lifetime;
- built-in structural components receive only ids, primitive indices/depths, and stable runtime
  references;
- `current()` is used by events and stable actions, not as a render-time subscription source;
- `renderNode` routes through the memoized connected block component;
- `renderEditable` renders the existing editable primitive from a subscribed block snapshot and
  does not reconstruct an object subtree;
- controlled rendering sees no runtime and keeps the current compatibility component branch;
- plugin renderer callbacks return React components that read the runtime with hooks; hooks are
  not called directly inside the registry callback;
- the runtime/context lives in a focused internal module if needed to avoid circular imports
  between `BlockRichTextEditor.tsx` and plugin renderers.

### Structural render instrumentation

Keep existing `editable-block` and `editable-surface` instrumentation. If wrapper-level fanout
cannot be proven from those events, add test-only events such as:

```ts
type BlockEditorStructuralRenderRole =
    | 'table'
    | 'table-row'
    | 'table-cell'
    | 'columns-board'
    | 'columns-column'
    | 'columns-card';
```

The event should include role and block id. Missing cells may use the owning row id plus column
index or a separate stable slot key. Do not expose instrumentation as persistent editor state.

## Phase 1: Add Selector-Ready Structural Data

### Derive table topology

In `packages/block-editor/src/connectedEditorView.ts`:

- add `BlockEditorTableTopologySnapshot` and the selected storage field;
- derive it only for document blocks whose metadata type is `table`;
- use `documentView.childIdsByBlockId` and `documentView.blocksById` rather than rebuilding a
  `RenderTreeNode` subtree;
- distinguish ordinary and nested-table rows from the row block metadata;
- compute maximum ordinary-row child count with a minimum of one;
- reuse the previous topology object when row ids and column count are unchanged;
- include the topology reference in document snapshot equality;
- preserve current snapshot identity for all non-table blocks;
- keep compatibility view fields unchanged until each renderer is converted in later phases.

Avoid a separate mutable table cache in the example store. `connectedRenderViews` remains the
single authoritative connected derivation.

### Verify selection projections

Add focused fixtures for:

- caret and same-cell text range selection;
- text selection spanning table cells;
- single and rectangular `table-cells` selection;
- focus-cell movement within an existing rectangle;
- row/block selection where row decoration is visible.

For each case, record which block snapshots change and whether their `selection` and
`blockLevelDecoration` values can drive current active/selected/focus wrapper classes.

If the current block-local projection is insufficient, add the narrowest identity-preserved
primitive to the cell snapshot builder. Do not add the full primary selection to the table root.

### Add topology identity tests

Extend `packages/block-editor/src/connectedEditorView.test.ts` to prove:

- cell text and inline-mark edits preserve table and row topology references;
- adding a cell below the existing maximum changes only the owning row's `childIds`;
- adding/removing the widest cell changes table column count;
- row insertion, deletion, and reorder update only required table/root topology;
- nested table rows are excluded from the outer column count;
- sparse rows still expose their actual cell ids rather than synthesized placeholder ids;
- table selection changes replace only cells/rows whose subscribed visual inputs changed;
- card title edits preserve board, column, sibling card, and unrelated column snapshots;
- moving a card changes source/destination column `childIds` and reuses unrelated snapshots;
- changing columns display metadata replaces the board block snapshot without changing child
  topology identities.

Use existing command helpers and registry configuration rather than hand-constructing invalid
formatted snapshots.

### Phase verification

- Focused connected/editor-view tests pass.
- Package typecheck passes.
- No React renderer path changes yet.

## Phase 2: Establish The Stable Connected Structural Runtime

### Extract the internal runtime boundary

- Add the internal runtime type, context/provider, and hook in a module that plugin renderers can
  import without importing `BlockRichTextEditor.tsx` back through a cycle.
- Move or wrap the connected-node render entry so the runtime can return memoized id-based nodes.
- Add a subscribed editable-by-id component for structural titles/headers/cells where a full
  `ConnectedBlockNode` would add the wrong wrapper.
- Preserve the existing relative-depth calculation using `baseDepth`; do not clone complete node
  subtrees to change depth.
- Reuse the current stable connected services and drag store rather than constructing parallel
  controller objects.

### Provide the runtime from the editor

In `BlockRichTextEditor.tsx`:

- construct one stable structural runtime when `hostRuntime.connectedStore` exists;
- provide it beside the current connected row and annotation runtimes;
- late-bind the current compatibility block context through a ref;
- ensure store, drag-store, `renderNode`, and `renderEditable` method identities remain stable;
- leave the runtime absent for controlled consumers;
- keep broad `pluginBlockRenderContext` available only for the compatibility branches and event
  services that still require it.

### Add runtime tests

Prove:

- the runtime object and methods survive selection, text, and drag updates;
- a subscribed editable-by-id component ignores unrelated store notifications;
- deleted block ids render consistently as `null`;
- relative-depth rendering matches the existing DOM depth/style behavior;
- a controlled editor with no connected store still renders structural plugins;
- recursive calls pass through the memoized connected component boundary.

### Phase verification

- Focused runtime/subscription tests pass.
- Package build and typecheck pass.
- Existing app tests pass before enabling connected structural branches.

## Phase 3: Convert Columns And Card Boards

### Split connected and compatibility branches

In `packages/block-editor/src/plugins/columnsRenderer.tsx`:

- keep the existing object-node implementation as a clearly named compatibility branch;
- make the renderer return a small component that selects the connected branch when the internal
  runtime is present;
- preserve renderer id, block type, `children: 'renderer'`, DOM classes, data attributes, ARIA
  labels, and public behavior;
- do not call hooks directly inside `BlockEditorBlockRenderer.render`.

### Add the connected board root

`ConnectedColumnsBoard` should:

- subscribe to the board block snapshot;
- read display mode from the subscribed metadata;
- render the board title through the subscribed editable-by-id path;
- map the board's stable `childIds` to memoized column components;
- preserve board depth and CSS variables;
- avoid passing its complete snapshot or a changing render context to columns.

### Add subscribed column components

For block display mode:

- subscribe to the column block and its drag snapshot;
- preserve row registration, dragging, root-drag, and drop-indicator classes;
- render the column node through the id-based relative-depth helper;
- ensure its children remain independently subscribed.

For card display mode:

- subscribe to the column block and drag snapshot;
- render the column title through the editable-by-id helper;
- map the column's `childIds` to memoized card components;
- preserve column handles, wrappers, classes, and empty-column drop surfaces;
- keep child/card ids stable across unrelated card edits.

### Add subscribed card components

Each connected card should:

- subscribe to the card block snapshot and per-block drag snapshot;
- drive selected/focus classes from its block-level decoration;
- preserve row registration and the move-card handle;
- render its title through the subscribed editable-by-id helper;
- render body `childIds` through the connected node helper at the current relative depth;
- keep stable keys so a move between columns reuses the same card component/DOM where React's
  ownership rules permit;
- avoid receiving the source/destination column snapshot as a prop.

### Remove columns from compatibility classification

After the connected branch passes behavior tests:

- classify only the built-in `columns` renderer/type as connected;
- ensure its document snapshots no longer retain compatibility document/overlay references;
- keep custom renderers for the same or other structural block types on their documented fallback
  unless renderer identity/configuration makes the built-in distinction explicit;
- keep polls, slides, and table compatibility behavior unchanged in this phase.

### Columns tests

Run and extend cases for:

- block-mode columns and card-mode columns;
- board, column, and card title editing;
- editing nested card body blocks;
- switching display mode;
- moving a card within and between columns;
- dropping into an empty column;
- distinguishing append-to-column from nest-under-card targets;
- reordering columns;
- ordinary block selection on cards;
- mirrored updates in the second editor;
- controlled rendering without a connected runtime.

Add an initial fanout assertion proving one card edit leaves sibling editable surfaces unchanged.

### Phase verification

- Focused columns/card app tests pass.
- Connected-view compatibility fields are absent for built-in columns snapshots.
- Package build/typecheck and example typecheck pass.

## Phase 4: Convert Table Topology

### Split connected and compatibility branches

In `packages/block-editor/src/plugins/tableRenderer.tsx`:

- keep the existing object-node implementation as the controlled compatibility branch;
- select a connected table component only when the structural runtime exists;
- preserve renderer registration, DOM structure, roles, classes, data attributes, insert controls,
  and ARIA labels;
- keep current table command and hit-testing behavior behind late-bound services.

### Add the connected table root

`ConnectedTableBlock` should:

- subscribe to the table block and require its table topology snapshot;
- render the table title through the editable-by-id helper;
- use subscribed `rowIds` and `columnCount` for grid layout and insert controls;
- own table-local cell drag and cell selection gesture state initially;
- map row ids to memoized row components;
- pass only table id, row id, row index, column count, and narrow local gesture projections;
- preserve nested tables recursively through the connected table component.

### Add subscribed table rows

Each connected row should:

- subscribe to its row block snapshot and drag snapshot;
- distinguish an interstitial nested-table row from an ordinary row by subscribed metadata;
- render nested-table rows once, at relative depth zero, without also treating them as cell rows;
- drive row block selected/focus classes from its own decoration;
- preserve row registration and block/cell drop indicators;
- render the row header through the editable-by-id helper with the existing header options;
- use its `childIds` as real cell ids and synthesize missing slots only from `columnCount`;
- preserve row insertion controls and before/after row ids from the table's ordered row array.

### Add subscribed table cells

Each connected cell/slot should:

- receive a real `cellId` or `null` plus row id and column index;
- subscribe to the cell block snapshot and drag snapshot when a real cell exists;
- drive selected, focus, active, and drag-candidate classes from narrow snapshot/local inputs;
- render the cell editable block through the subscribed editable-by-id helper;
- render cell body children through id recursion at the current relative depth;
- render a nested table cell through the connected table branch exactly once;
- preserve missing-cell creation and its stable row/column target;
- preserve copy/cut/paste, table keyboard handling, undo/redo, and border pointer handling;
- avoid receiving the complete row snapshot, global selection, or plugin context.

### Preserve table event behavior with current services

Audit every table callback and layout effect:

- read current selection only at event execution time;
- resolve rectangle and full-column selections against current state;
- keep pointer capture and window listener cleanup unchanged;
- keep cell/row/block drag target hit testing late-bound;
- keep selection focus and retained selection updates on existing controller/table actions;
- avoid putting a changing current context in effect dependency arrays by using stable runtime
  methods or stable event wrappers;
- ensure unmount during row/cell deletion cancels or safely ignores an active gesture.

### Remove table from compatibility classification

After the connected branch passes behavior tests:

- classify the built-in table renderer/type as connected;
- stop retaining complete document/overlay compatibility views in built-in table snapshots;
- subscribe table/row/cell wrappers to `compatibility: false` drag snapshots;
- leave custom structural renderers, polls, and slides on compatibility invalidation.

### Table behavior tests

Run and extend cases for:

- simple, large, sparse, mixed, and nested tables;
- title, row-header, cell, and nested child editing;
- row and column insertion;
- missing-cell creation;
- Tab and arrow navigation;
- border selection and rectangular selection drag;
- selected cell, focus cell, and active cell styling;
- Delete over partial/full table cell selections;
- plain/rich copy, cut, and paste;
- undo/redo while a cell selection owns focus;
- moving cells, columns, rectangles, and rows;
- dragging normal blocks into cells and selected cells out to blocks;
- mirrored updates and controlled rendering.

### Phase verification

- Focused table app tests pass.
- Built-in table snapshots no longer retain compatibility document/overlay views.
- Package build/typecheck and example typecheck pass.

## Phase 5: Narrow Structural Selection And Drag Fanout

### Measure wrapper and editable fanout

Add structural instrumentation if existing editable events cannot show wrapper visits. Measure:

- caret movement within one cell;
- caret/range movement between two cells;
- small and large rectangular `table-cells` selection changes;
- row selection;
- cell/column/row drag pointer movement;
- card drag within one column and across columns;
- column reorder and drop-indicator movement.

Record actual changed block/role ids before setting bounds. Affected selected cells and changed
source/destination topology owners are legitimate; unrelated siblings are not.

### Project table-local gesture state

Keep `cellDrag` and `cellSelectionDrag` at the table root if memoized children receive stable
row/cell-local projections. Examples include:

- whether this cell is the drag source;
- whether this cell exposes a drag affordance;
- a matching before/after cell slot indicator;
- a matching row-slot indicator;
- whether this cell is the current selection-drag focus.

Reuse projection objects or primitives for unaffected rows/cells. Do not pass the complete drag
object to every component.

If pointer movement still visits every table row/cell:

- add a package-local table interaction store keyed by table/row/cell id;
- reuse unchanged snapshots exactly;
- keep pointer refs and hit testing in the table interaction owner;
- subscribe only drag source, old/new target, and affected selected cells/rows;
- do not put this state into the example Zustand store or CRDT history.

### Narrow ordinary block drag subscriptions

- Use the existing block drag store with `compatibility: false` for columns, cards, table rows, and
  real cells.
- Ensure old and new drop-indicator wrappers both update as a target moves.
- Ensure dragging a subtree updates every wrapper whose own visual `isDragging` state changes,
  but not unrelated table/board siblings.
- Keep cell-specific block drop targets consistent with existing table slot classes.

### Add focused fanout assertions

Use explicit block/role-id sets where deterministic:

- an in-cell caret move changes one cell surface/wrapper at most;
- a move between cells changes the old/new active cells and any rows with changed focus styling;
- a small rectangle update changes only cells entering/leaving/focusing the rectangle;
- one card title edit changes only that card surface in the local editor plus documented mirrored
  and neighbor dependencies;
- moving a card revisits source/destination columns and affected drag/drop wrappers while unchanged
  card surfaces remain stable;
- moving a drop target does not revisit unrelated tables or boards.

Use proportional bounds for large rectangle selections rather than a fixed two-cell expectation.

### Phase verification

- Focused fanout tests pass consistently.
- Pointer-move tests do not show table-wide or board-wide wrapper visits for local target changes.
- Existing Workstream 4 and 5 fanout assertions still pass.

## Phase 6: Regression Verification, Compatibility, And Cleanup

### Complete the React fanout matrix for this workstream

Using `large-table` and `card-columns` or a larger generated board fixture, add final assertions:

1. Cell text edit fanout is bounded to the edited local/mirrored cell plus genuine navigation
   dependencies.
2. In-cell caret movement does not render all 35 table cell surfaces.
3. Cross-cell movement updates only old/new affected cells/rows.
4. Rectangle selection fanout matches cells whose decoration/focus changed.
5. Card title/body edits do not render sibling card surfaces.
6. Card movement changes source/destination ownership without rendering unchanged card surfaces.
7. Nested table editing does not render unrelated outer rows or sibling nested tables.

Do not make raw elapsed-time assertions the only signal. Workstream 7 remains responsible for the
general `<50ms` timing case and final budgets.

### Verify compatibility boundaries

- Add or retain a controlled editor test with tables and card columns and no connected store.
- Confirm public plugin tests and TypeScript fixtures require no new connected methods.
- Confirm custom `children: 'renderer'` plugins still receive complete object nodes.
- Confirm polls and slides still receive compatibility document/overlay and drag invalidation.
- Confirm only built-in table and columns renderers opt into the internal structural runtime.

### Cleanup

- Remove connected table/columns use of complete `RenderTreeNode` subtrees.
- Remove obsolete compatibility fields only where no remaining renderer uses them.
- Keep generic compatibility lookup and rendering clearly named for polls, slides, and custom
  renderers.
- Remove unused broad selection, decoration, and drag reads from connected structural components.
- Keep controlled compatibility components close enough to compare behavior, but avoid sharing
  changing object contexts with connected components.
- Add succinct comments only for nested-table classification, table-wide column count, and other
  non-obvious ownership rules.
- Update `implementation-log.md` with concise phase outcomes, issues, and verification results.
- Update phase statuses in this plan incrementally during implementation.
- Run `git diff --check` on touched source, tests, and task documentation.

## Verification Checklist

Run focused checks after each phase, then the full matrix at completion:

```sh
pnpm --filter @umkehr/block-editor exec vitest run src/connectedEditorView.test.ts src/editorView.test.ts src/blockDragStore.test.ts
pnpm --filter @umkehr/block-editor build
pnpm --filter @umkehr/block-editor test
pnpm --filter @umkehr/block-editor typecheck
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/editorStore.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/documentFixtures.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/typingPerf.test.ts
pnpm --filter @umkehr/example-block-rich-text build
pnpm run typecheck:examples
```

Use `exec vitest run ...`; do not insert an extra `--` before `run` or Vitest may ignore the file
filters.

Manual smoke checks:

- edit table titles, row headers, cells, and nested cell children;
- use sparse and nested tables;
- add rows, columns, and missing cells;
- move caret and ranges within/between cells;
- create, extend, clear, copy, cut, and paste rectangular cell selections;
- drag cells, columns, rectangles, rows, and normal blocks across table boundaries;
- edit board, column, card, and card-body text;
- move cards within/between columns and into an empty column;
- reorder columns and verify drop-indicator placement;
- switch a columns board between blocks and cards;
- repeat representative edits in both synced editors;
- render tables and columns through a controlled editor with no connected runtime.

## Definition Of Done

- Table topology snapshots are cached with explicit identity tests.
- Tables, rows, cells, boards, columns, and cards render from ids on the connected path.
- Connected built-in table/columns snapshots do not retain complete document or overlay views.
- Connected structural components receive stable runtime services and narrow subscribed data.
- Event handlers read current state and selection through late-bound services.
- Sparse rows and nested tables retain existing layout and behavior.
- Selection, clipboard, keyboard, undo/redo, and structural drag/drop tests pass.
- Cell caret/text changes and card edits have bounded editable-surface fanout.
- Rectangle selection and card/table drag fanout is limited to visually/topologically affected
  components.
- Existing main-document and annotation fanout tests still pass.
- Custom renderers, polls, slides, and controlled consumers retain the compatibility path.
- Package build, tests, typecheck, example build, and example typechecks pass.
