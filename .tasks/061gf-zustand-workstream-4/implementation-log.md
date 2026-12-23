# Implementation Log

Last updated: 2026-07-15.

## Phase 1: Selector-Ready Derived Data

- Started Phase 1.
- Issue: the initial connected-view fixture used a hyphenated CRDT actor id, which the Lamport id
  validator rejects. Changed the fixture actor to `connectedview`; production code was unaffected.
- Added store-agnostic connected root/block snapshot types and an identity-preserving pure builder.
- Added block-local selection, annotation, link visibility, attachment, UI, neighbor, and layout
  projections without including the full CRDT state in row snapshots.
- Added four focused tests covering within-row selection, cross-row selection, text/neighbor
  invalidation, and inline annotation isolation.
- Verification: 9 focused connected/editor-view tests passed; package typecheck passed.

Phase 1 complete.

## Phase 2: Cached Example Store Snapshots

- Started Phase 2.
- Added authoritative `connectedRenderViews.left/right` to the example store and derived them from
  committed document, overlay, attachment, and per-block UI state.
- Updated history/runtime rebuilds plus direct overlay, UI, reset, import, fixture, and attachment
  actions so connected snapshots update in the same store transaction.
- Added store identity assertions for selection-only updates, mirrored text edits, and unrelated
  state changes.
- Issue: the example TypeScript build resolves package subpaths from `@umkehr/block-editor/dist`,
  so it could not see the new source module until the package was built. Built the package first;
  no module-resolution workaround was added.
- Verification: all 9 focused store tests passed; example TypeScript compilation passed after the
  required package build.

Phase 2 complete.

## Phase 3: Stable Connected-Store Adapter

- Started Phase 3.
- Added an optional store-agnostic connected adapter to the package host runtime plus narrow
  `useSyncExternalStore` root/block hooks.
- Added a stable example adapter that captures only the editor id and vanilla store API.
- Added a hook test proving unrelated store notifications retain the row snapshot and do not
  rerender its subscriber.
- Verification: all 10 focused store/adapter tests passed; package build and example typecheck
  passed.

Phase 3 complete.

## Phase 4: Connected Core Editable Rows

- Added stable connected render services that late-bind the current compatibility context without
  putting it on the row subscription surface.
- Added memoized connected rows that subscribe to cached block snapshots and project selection,
  annotation, link visibility, rainbow, and UI data before invoking the existing editable
  primitive.
- Preserved the existing contentEditable DOM replacement, selection restore, command, and event
  behavior rather than duplicating the command closure pipeline.
- Verification: package typecheck passed and the full app behavior suite was used during the row
  handoff.

Phase 4 complete.

## Phase 5: Id-Recursive Connected Rendering

- Added a memoized connected document root subscribed to linear/positioned root snapshots.
- Added id-recursive child rendering and connected block render services for ordinary and
  snapshot-local built-in renderers.
- Kept tables, columns, polls, slides, and unknown stateful renderers on an explicit compatibility
  subtree path while preserving the controlled editor's existing broad path.
- Bug: the first compatibility implementation passed the block-local selection sentinel into
  structural renderers. This broke table and slide selection behavior. Compatibility subtrees now
  receive the full current selection/context, while ordinary rows remain projected.
- Verification: representative table, columns, slide, and ordinary row tests passed after the fix.

Phase 5 complete.

## Phase 6: Per-Block Drag Subscriptions

- Added a package-local external drag store with identity-preserved per-block snapshots and a
  compatibility version for structural subtrees.
- Kept pointer gesture refs, row DOM refs, hit testing, and stable drag actions in
  `useBlockReorder`; Zustand remains document/overlay-only.
- Bug: the first connected run did not rerender structural compatibility roots for drag status or
  ordinary rows for rainbow mode, producing 51 concentrated app failures. Added the drag store and
  made rainbow mode an explicit connected snapshot dependency.
- Verification: all 262 active app tests passed; 1 existing performance test remains skipped.

Phase 6 complete.

## Phase 7: Fanout Verification And Cleanup

- Started Phase 7.
- Bug: the first deep fanout assertion showed the old/new selected roots rerendering their full
  descendant chains. Recursive JSX inside the named function passed to `memo` resolved to that
  inner function and bypassed the memoized outer constant. Renamed the inner component function so
  recursion goes through the `memo` boundary.
- Verification issue: two store tests still treated rainbow mode as unrelated connected state.
  Rainbow intentionally changes every row's serialized output, so the identity checks now use a
  key-performance sample update instead.
- Added large flat and five-level nested fanout assertions. Observed bounds are two old/new rows
  for cross-block caret movement, one row for an in-block move, four renders across two replicas
  for the edited row plus its navigation-dependent successor, and two old/new rows for a deep
  nested move.
- Added a focused drag-store identity test proving unrelated block snapshots are reused while
  compatibility renderers receive a version change.
- Cleanup: replaced a hook-derived adapter parameter type with the explicit vanilla store type and
  reused one empty attachment map during reset derivation.
- Verification: all 105 package tests passed; package build and typecheck passed.
- Verification: 80 focused store/fixture/typing tests passed; 1 existing typing performance case
  remains skipped.
- Verification: all 264 active app tests passed; 1 existing many-block timing test remains skipped.
- Verification: block-rich-text production build passed with the existing Vite large-chunk
  warning.
- Verification: the controlled `app-block-notes` typecheck and all configured example workspace
  typechecks passed.
- Verification: focused source/documentation `git diff --check` passed.
- Manual check limitation: in-app browser control was unavailable in this session. The local Vite
  server returned HTTP 200 at `http://127.0.0.1:5174/`; the full DOM app suite covers typing,
  selection, drag/drop, tables, columns, slides, annotations, history, and controlled behavior.

Phase 7 complete.

## Workstream 5-7 Handoff

- Main document rows now recurse by id and subscribe through cached per-block snapshots.
- Tables, columns, polls, slides, and unknown stateful renderers use an explicit compatibility
  subtree invalidated by document/overlay and drag compatibility versions.
- Annotation destinations and annotation body blocks remain on their existing broad path for
  Workstream 5.
- Structural renderer id topology remains assigned to Workstream 6.
- Workstream 7 can extend the new exact-id fanout tests and decide whether to revive the skipped
  raw `<50ms` timing assertion.
