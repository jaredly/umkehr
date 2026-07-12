# Implementation Log

## Phase 0: Orientation

- Confirmed the current Git status shows no tracked jigsaw source edits.
- Noted one unrelated untracked task directory: `.tasks/05vj2-jigsaw-ui/`.
- Starting with local state and persistence plumbing before the visual layout
  rewrite.

## Phases 1-2: State And Persistence

- Added `JigsawSubBoardPlacement`, per-sub-board `placements`, and defensive
  localStorage load/save helpers for sub-board open/collapsed state and
  placement.
- Threaded an optional local UI storage key through app panel props and the
  jigsaw panel.
- Added storage scopes for local-first, server normal document views, PeerJS,
  solo/local simulator paths, and jigsaw-strangers sessions.
- Issue/workaround: server merge-review preview panels do not currently receive
  a direct document id at their render boundary, so those preview-only panels
  remain in-memory for this pass.

## Phases 3-7: Controls, Placement Groups, Pills, And Interactions

- Moved "New sub-board" into a floating viewport control cluster next to the
  dark/light button.
- Replaced the bottom tab dock with six placement groups. Expanded sub-boards
  render as panels; collapsed sub-boards render as clickable pills in their
  placement group.
- Added a custom per-panel placement icon menu with the six requested placement
  options.
- Preserved existing sub-board pan, pinch/command-wheel zoom, reset, and shared
  height behavior. Resize direction now depends on top vs bottom placement.
- Added a minimap offset only when a bottom-right sub-board group exists, instead
  of moving the minimap for all open sub-boards.
- Build check: `npm run build` completed successfully. The command emitted the
  existing environment warning `Error connecting to agent: Operation not
  permitted`, then completed the TypeScript and Vite build.

## Phase 8: Validation And Collision Fix

- Issue: first Playwright run used `npm exec playwright ...`, which this npm
  interpreted incorrectly. Reran as `npm exec -- playwright ...`.
- Issue: smoke testing found that a top-right sub-board panel could overlap a
  new bottom-left panel in the minimum-height viewport and intercept clicks on
  the bottom-left placement control.
- Fix: added overlay state classes for mixed top/bottom placement groups and
  capped sub-board group height only when top and bottom placements coexist.
  The top-right case reserves extra clearance for the floating viewport
  controls.
- Test check: `npm exec -- playwright test -c playwright.config.ts
  tests/smoke/jigsaw-solo.spec.ts` passed: 8 tests.
- Test check: `npm exec vitest --
  src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx` passed: 9 tests.
- Build check: `npm run build` passed. It still emits the environment warning
  `Error connecting to agent: Operation not permitted` and the existing Vite
  large-chunk warning.
