# Implementation Log: Jigsaw Board Mouse-Wheel Panning

## Phase 1: Setup And Inspection

- Created this log.
- Checked `git status --short`.
- Noted pre-existing untracked paths outside this task, including `.tasks/05mh5-jigsaw-rearch/`, `.tasks/05n3m-mobius-bugsquashing/`, `.tasks/mobius-bugs.md`, and `examples/react-crdt/src/apps/jigsaw/testdata/`.
- Confirmed the current `JigsawPanel.tsx` has newer projection helpers than the research snapshot, but the relevant pan state is still `viewport` for the outer canvas and `torusViewport` for the surface board.

## Phases 1-3: Pan Routing And Moving Grids

- Added shared `panOuterBy` and `panSurfaceBy` callbacks in `JigsawPanel.tsx`.
- Routed plain wheel events over the torus/mobius viewport to `torusViewport` only when `renderedSurfacePlacedPositions.size > 0`.
- Preserved ctrl/meta wheel as outer-canvas zoom.
- Preserved mobius vertical-only behavior through `panSurfaceBy`, which keeps `panX` at `0` for mobius boards.
- Added CSS custom properties for outer and surface grid positions.
- Updated `.jigsawViewport` and `.jigsawTorusViewport` background positions so grids move with their corresponding pan state.
- Workaround/adjustment: the plan mentioned `placedPieces`, but the current component already exposes the exact surface-board rendered positions. Used `renderedSurfacePlacedPositions.size` to match the answered requirement: only pieces placed on the surface board should enable surface-wheel panning.

## Phase 4: Smoke Coverage

- Extended `tests/smoke/jigsaw-solo.spec.ts` in the existing torus test.
- Added empty-surface fallback coverage: wheel over the empty torus board changes the outer canvas transform and outer grid, while leaving the torus grid unchanged.
- Added surface-wheel coverage after a piece is placed on the torus board: wheel over the board changes the torus grid and torus piece position, while leaving the outer transform/grid and unplaced shelf piece unchanged.
- Issue encountered: after testing empty-surface fallback, the outer canvas has moved, so the previously sampled unplaced piece screen coordinates are stale. Re-read the hit-testable unplaced piece before dragging it onto the surface.

## Phase 5: Verification

- Ran `pnpm exec playwright test tests/smoke/jigsaw-solo.spec.ts` from `examples/react-crdt`.
- Result: passed, 7/7 tests.
- Ran `pnpm exec tsc --noEmit` from `examples/react-crdt`.
- Result: exited successfully.
- Environment warning: the TypeScript command printed `Error connecting to agent: Operation not permitted`, but returned exit code 0 and produced no TypeScript diagnostics.
