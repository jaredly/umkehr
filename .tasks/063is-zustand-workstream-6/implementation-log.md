# Implementation Log

Last updated: 2026-07-17.

## Phase 1: Selector-Ready Structural Data

- Started Phase 1.
- Confirmed the worktree contains unrelated in-progress changes; implementation is scoped to the
  block editor, block-rich-text example, and this task directory.
- Added an identity-preserved table topology snapshot containing stable row ids and the table-wide
  maximum column count.
- Added tests proving cell edits and table-cell selection changes preserve topology while adding a
  column replaces the aggregate count.
- Test fixture issue: converting the existing split two-root fixture into a table violated the
  CRDT insertion helper's adjacency precondition. Used a fresh single-root `createTable` fixture,
  matching existing command tests; production code was unchanged.
- Verification: 8 connected-view tests passed; package typecheck passed.

Phase 1 complete.

## Phase 2: Stable Connected Structural Runtime

- Started Phase 2.
- Added a package-internal connected structural runtime with stable store, drag-store,
  current-service, id-node, and subscribed editable entry points.
- Kept hooks inside returned React components and preserved the public plugin renderer contract.
- Added a memoized structural editable component that subscribes by block id and reuses the
  existing editable primitive and late-bound controller services.
- Verification: package typecheck and 9 focused connected/drag-store tests passed.

Phase 2 complete.

## Phase 3: Connected Columns And Card Boards

- Added connected board, block-mode column, card-mode column, and card component boundaries.
- Board/column/card ownership now renders from stable child ids; titles and body blocks use the
  subscribed structural runtime paths.
- Structural wrappers subscribe to per-block decorations and drag snapshots.
- Kept the original object-node renderer as the controlled compatibility branch.
- Added `columns` to the connected built-in renderer set, removing complete document/overlay
  dependencies from connected board snapshots.
- Verification: all 14 focused columns/card tests passed; package build and typecheck passed.

Phase 3 complete.

## Phase 4: Connected Table Topology

- Added connected table, row, row-header, cell, missing-cell, and nested-table component
  boundaries.
- Tables render subscribed row ids and cached column count; rows render subscribed cell ids and
  synthesize sparse slots without object subtrees.
- Added an explicit `activeTableCell` snapshot primitive matching the existing focus-cell helper,
  so active/drag-candidate styling does not depend on a global render-time selection read.
- Preserved table title/header/cell editing, nested tables, insertion controls, selection,
  clipboard, keyboard, undo/redo, and cell/row/block drag actions through late-bound services.
- Kept the original table renderer as the controlled compatibility branch and moved the built-in
  table type onto the connected renderer set.
- Verification: all 46 focused table/cell/header tests passed; package build and typecheck passed.

Phase 4 complete.

## Phase 5: Narrow Structural Selection And Drag Fanout

- Added large-table selection/edit and card-title edit fanout assertions.
- Issue: the first card assertion required zero sibling surfaces, but the next flattened editable
  row legitimately changes because its cached previous-block length is a navigation dependency.
  Tightened the bound to the edited card plus at most that one documented neighbor.
- Projected table-local cell drag state to only source/selected/target rows and cells instead of
  passing the complete changing drag object to every table wrapper.
- Reused the existing block drag store with non-compatibility per-block snapshots for tables,
  rows, cells, columns, and cards.
- Verification: both new fanout assertions and all 62 focused structural behavior tests passed.

Phase 5 complete.

## Phase 6: Regression Verification And Cleanup

- Started Phase 6.
- Compatibility issue found during final review: connected renderer classification was based only
  on block type, so a custom renderer replacing the built-in table/columns renderer could receive
  a shallow node. Restricted structural connected opt-in to the built-in renderer ids; custom
  replacements retain complete compatibility nodes.
- Verification: all 109 package tests passed; package build and typecheck passed.
- Verification: all 267 active app tests passed; 1 existing many-block performance test remains
  skipped.
- Verification: 81 active editor-store, fixture, and typing-performance tests passed; 1 existing
  typing-performance case remains skipped.
- Verification: the block-rich-text production build and all configured example workspace
  typechecks passed. The build retains its existing large-chunk warning.
- Final focused compatibility/connected tests (17) and source/documentation `git diff --check`
  passed.

Phase 6 complete.
