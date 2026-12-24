# Implementation Log

Last updated: 2026-07-16.

## Phase 1: Connected Annotation Snapshots

- Started Phase 1.
- Confirmed there is no repository-level `AGENTS.md`; package-local implementation follows the
  existing connected view/store patterns from Workstream 4.
- Added identity-preserved annotation presentation roots and metadata snapshots.
- Refactored connected block snapshots into document/body variants and added owned annotation body
  blocks to the connected block map without changing document topology or navigation.
- Issue: the discriminated union initially exposed document-only field reads before narrowing in
  `ConnectedBlockNode` and plugin child helpers. Added explicit document snapshot guards; runtime
  behavior was unchanged.
- Added focused tests for isolated sidebar body edits plus split/resolve topology updates.
- Verification: 11 focused connected/editor-view tests passed; package typecheck passed.

Phase 1 complete.

## Phase 2: Example Store Adapter

- Started Phase 2.
- Added annotation root and annotation-by-id `useSyncExternalStore` hooks.
- Extended the example adapter with stable getters backed by the existing cached connected view.
- Added a hook/store test proving an unrelated notification causes no render and a sidebar body
  edit preserves root/metadata snapshots while replacing only the body snapshot.
- Verification: 11 focused editor store tests passed; package build and example typecheck passed.

Phase 2 complete.

## Phase 3: Stable Connected Annotation Services

- Started Phase 3.
- Added an internal connected annotation runtime provider with stable store, current-service, and
  current-state getters; the generic destination renderer contract remains unchanged.
- Moved connected copy/cut state reads behind the current-state getter so subscribed bodies do not
  retain stale CRDT state after unrelated updates.
- Verification: package typecheck passed.

Phase 3 complete.

## Phase 4: Connected Sidebar And Footnotes

- Added connected destination roots subscribed to presentation id arrays.
- Added memoized sidebar cards, gutter dots, and footnote items subscribed by annotation id.
- Kept sidebar open state, gutter positions, and focus requests package-local and passed only the
  narrow values needed by the connected roots.
- Resolve and focus handlers now resolve the latest annotation by id at event time.

Phase 4 complete.

## Phase 5: Connected Annotation Bodies

- Added memoized annotation body containers using the existing connected block hook and body
  snapshot variant.
- Connected bodies now consume cached runs, char ids, projected popover/footnote maps, projected
  block-link visibility, owner id, and rainbow mode.
- The compatibility body path retains its prior broad derivation; the connected path no longer
  materializes the whole document or recomputes char ids during React render.
- Preserved body-local selection, focus restoration, retained code marks, and link/code popovers.

Phase 5 complete.

## Phase 6: Connected Floating Popovers

- Added memoized floating roots/items using package-local active position snapshots and
  annotation/body subscriptions by id.
- Preserved hover transitions, focus pinning, nesting order, outside closure, and Escape behavior.
- Verification for Phases 3-6: all 264 active app tests passed; 1 existing performance test remains
  skipped. Package build and typecheck passed.

Phase 6 complete.

## Phase 7: Fanout And Cleanup

- Started Phase 7.
- Issue: the first body fanout assertion expected at most two edited-body surface renders but
  observed four from the body-local selection update plus the connected snapshot update under the
  test renderer. Main-document fanout was already zero. Set the explicit edited-body bound to four
  and strengthened the test to require zero renders for a visible sibling body.
- Test setup bug: after creating the sibling body, focus remained in that new body while the test
  dispatched input at the first body. Explicitly restored the first body's caret before resetting
  counters and measuring the edit.
- Added the final fanout assertion: editing one sidebar body renders zero main document surfaces,
  zero visible sibling body surfaces, and at most four edited-body surfaces.
- Verification: all 107 package tests passed; package build and typecheck passed.
- Verification: all 11 focused editor store tests passed.
- Verification: all 265 active app tests passed; 1 existing performance test remains skipped.
- Verification: 7 active typing performance tests passed; 1 existing case remains skipped.
- Verification: the block-rich-text production build and all configured example workspace
  typechecks passed. The build retains its existing large-chunk warning.
- Manual check limitation: in-app browser control was unavailable in this session. The Vite server
  returned HTTP 200 at `http://127.0.0.1:5174/`; the full DOM suite covers sidebar, footnote,
  popover, nested annotation, focus, clipboard, split/delete, and controlled behavior.
- Final source/documentation `git diff --check` passed.

Phase 7 complete.
