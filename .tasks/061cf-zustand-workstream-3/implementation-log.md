# Implementation Log

Last updated: 2026-07-15.

## Phase 1: Stable Event Semantics

- Started Phase 1.
- Added a package-local `useStableEvent` hook that retains callback identity and invokes the latest
  render's implementation.
- Added focused hook coverage for identity, argument/return forwarding, and latest implementation
  behavior.
- Added latest replica, registry, and external callback refs to the package editor as groundwork
  for controller extraction; command routing is unchanged in this phase.
- Added focused hook coverage in the existing DOM-enabled example test environment.
- Verification: focused stable-event test passed.
- Verification: package typecheck passed.

Issue: the first offline lockfile refresh recreated `node_modules` and then failed because the
unrelated root `dosido@1.1.1` tarball was not in pnpm's local store. Workaround: reran the normal
workspace install with lockfile updates enabled; it restored dependencies successfully with the
repository's existing cyclic-workspace and peer warning summaries.

Cleanup: an initial package-local test location required a reverse development dependency on the
integration-test package and introduced an avoidable workspace cycle. Moved the test to the
already DOM-enabled block-rich-text example and removed those package dev dependencies.

Phase 1 complete.

## Phase 2: Stable Editor Controller

- Started Phase 2.
- Added a typed `BlockEditorController` containing the row-facing command, selection, clipboard,
  popover, drag, block-UI, undo/redo, and instrumentation actions.
- Wrapped the existing behavior-rich callbacks at the controller boundary with stable events, so
  controller methods keep identity while dispatching to the latest implementation.
- Replaced fresh row-facing availability wrapper lambdas with stable controller methods.
- Split the controller from the changing compatibility render snapshot and exposed a test-only
  controller identity probe.
- Added an app test proving the same controller object survives a real selection and text-edit
  cycle.
- Verification: all 101 package tests passed.
- Verification: package typecheck and build passed.
- Verification: focused connected-editor controller identity test passed.

Implementation note: the existing callbacks retain their internal `useCallback` dependencies for
now. Stable-event wrappers at the controller boundary provide late binding without rewriting the
editor's command behavior in the same phase.

Phase 2 complete.

## Phase 3: Authoritative Connected UI State

- Started Phase 3.
- Replaced `baselineOverlayViews` with authoritative `overlayViews` derived from per-editor live
  overlay inputs.
- Added per-editor live focus, drag selection, selection-extension, annotation-body selection, and
  pending-mark state.
- Added identity-preserving store actions for live overlay updates and poll, slide-deck, and
  orphan-slide UI state.
- Added slide-deck current-slide normalization against current document topology.
- Preserved reset behavior for cursor, import, reset, and fixture replacement runtime paths.
- Expanded the focused store suite to 9 tests covering overlay isolation, per-block UI identity,
  normalization, and transient UI reset.
- Verification: example TypeScript compilation passed.
- Verification: all 9 focused store tests passed.

Phase 3 complete.

## Phase 4: Package Host Adapter

- Started Phase 4.
- Added store-agnostic package types for live overlay inputs, per-block UI, host actions, and an
  optional host runtime.
- Added an optional `hostRuntime` prop while preserving the existing controlled editor props.
- Refactored focus, drag selection, extension, annotation-body selection, pending marks, poll,
  slide-deck, and orphan-slide setters through host-aware stable adapters.
- Kept all local React hooks unconditional as the controlled fallback.
- Supplied document and overlay views now short-circuit package-local builder calls; omitted host
  runtimes continue using the existing builders and previous-view reuse.
- Routed external reset signals through one host reset action while preserving local popover,
  retained-mark, DOM-ref, and timer cleanup.
- Verification: all 101 package tests passed.
- Verification: package typecheck and build passed.

Phase 4 complete.

## Phase 5: Connect the Zustand Runtime

- Started Phase 5.
- Added stable connected host actions that capture only the editor id and vanilla store API.
- Connected each package editor to the exact store registry, document view, live overlay view,
  overlay inputs, and per-block UI snapshot.
- Connected host actions use current `store.getState()` methods rather than selected render
  closures.
- The supplied store views now bypass package-local document and overlay builders; controlled
  consumers continue using local derivation.
- Verification: all 9 focused store tests passed.
- Verification: example TypeScript compilation passed.
- Verification: all 262 active app tests passed; 1 existing performance test remains skipped.

Bug: the initial connected implementation lost the current slide when entering presentation mode.
An add-slide command emits its current-slide host effect before the new document state commits;
the generic store action normalized that new id against the old document and replaced it with the
first slide. Fix: store generic command-effect updates verbatim, then normalize during the runtime
rebuild against the committed document. Also changed the package slide updater to derive from its
functional updater's current map rather than a render-closure getter, preserving back-to-back
updates.

Phase 5 complete.

## Phase 6: Drag Isolation and Row Handoff

- Started Phase 6.
- Changed `useBlockReorder` to late-bind its `onMove` callback so active pointer listeners commit
  through the latest command implementation.
- Added a memoized `BlockReorderStatus` snapshot separate from stable `registerRow` and `startDrag`
  actions.
- Added changing drag status to the compatibility render snapshot without putting it on the
  controller.
- Added a narrow stable controller context and `useBlockEditorController` hook for the Workstream
  4 row handoff; `RenderBlockContext` remains private.
- Verification: all 101 package tests passed.
- Verification: package typecheck passed.

Phase 6 complete.

## Phase 7: Full Verification and Cleanup

- Started Phase 7.
- Removed unused latest replica/registry refs after confirming stable-event controller wrappers
  already provide the required late binding.
- Moved stable-event hook coverage into the example's existing DOM test environment and removed an
  avoidable reverse package test dependency.
- Verification: package build and typecheck passed.
- Verification: all 100 package tests passed.
- Verification: 10 focused stable-event/store tests passed.
- Verification: all 262 active app tests passed; 1 existing performance test remains skipped.
- Verification: the independent `app-block-notes` controlled consumer typecheck passed.
- Verification: all configured example workspace typechecks passed.
- Verification: the block-rich-text production build passed with the existing Vite large-chunk
  warning.
- Verification: `git diff --check` passed for the task's code and documentation surface.

Issue: after removing the temporary package test dependencies, pnpm's dependency-status check
required `node_modules` reconciliation. The offline attempt was blocked by the configured
supply-chain verifier making registry lookups despite `--offline`; stopped its retry loop and ran
the normal approved install, which completed with existing peer warning summaries.

Phase 7 complete.

## Workstream 4 Handoff

- Use `documentViews[editorId]`, `overlayViews[editorId]`, and `perBlockUi[editorId]` as the
  authoritative selector roots.
- Use `useBlockEditorController()` for stable row actions; do not pass a replica or recreate the
  old `RenderBlockContext` in store-connected rows.
- Use `BlockReorderStatus` as changing drag data and keep `registerRow`/`startDrag` on the stable
  controller.
- The connected shell still renders the broad compatibility tree. Workstream 4 should replace its
  recursive node-object path with id recursion and per-block equality-aware selectors.
- Annotation-by-id rendering, table/columns topology, and bounded render fanout remain assigned to
  Workstreams 5-7.
