# Implementation Log

## Phase 0: Setup

- Read `plan.md`, `JigsawBoard.tsx`, current sub-board dock rendering, and package scripts.
- Noted existing background-mode code in `JigsawBoard.tsx`; keeping this work scoped around sub-board viewport behavior.

## Phases 1-2: State And Create Behavior

- Added user-local `JigsawSubBoardViewport` state keyed by sub-board id.
- `createInitialJigsawSubBoardLocalState()` now initializes `viewports: {}`.
- Added default/clamp helpers with a fixed default zoom of `0.55`.
- New sub-boards now call the existing `openSubBoard(id)` path immediately after creation, preserving the two-open-board cap.
- Kept viewport lookup tolerant of missing `viewports` for older in-memory test mocks.

## Phases 3-7: Rendering, Pointer Math, Pan, Zoom, Styling

- Wrapped sub-board pieces in a transformed `.jigsawSubBoardCanvas` inside the clipped surface.
- Updated sub-board pointer conversion to account for local pan and zoom before storing logical CRDT coordinates.
- Added empty-space click-drag panning for each sub-board surface.
- Added compact `-`, `0`, and `+` controls for zoom out, reset, and zoom in.
- Reset restores `{panX: 0, panY: 0, zoom: 0.55}` for the target sub-board.
- Capped each expanded sub-board panel at `800px` with gap-aware two-panel CSS.
- Per the inline answer, wheel events over sub-boards are not intercepted; they continue bubbling to the main board wheel handler.

## Phase 8: Tests

- Added a focused jigsaw smoke test for create-open behavior, width cap, sub-board drag/drop, zoom out, pan, reset, and wheel bubbling to the main board.
- Updated the `JigsawStrangersPlaying.test.tsx` mock state to include `viewports: {}`.
- Tightened jigsaw smoke hit-test helpers to require the top hit element to be the piece or a child of it. This avoided selecting pieces visually covered by the open sub-board dock.
- Changed the first/new 12-piece jigsaw smoke setup to rely on the board creator's default 12-piece configuration instead of the stale `Number of pieces` select helper path.

## Phase 9: Validation

- `npm exec vitest -- src/apps/jigsaw`: passed, 16 files / 233 tests.
- `npm exec tsc -- -p tsconfig.json --noEmit`: passed. The shell printed an SSH agent warning, but the command exited 0.
- `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts -g "supports sub-board open-by-default"`: passed.
- `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts -g "contains jigsaw pieces|supports sub-board open-by-default"`: passed, 2 tests.

## Issues And Workarounds

- The first Playwright smoke run failed in the sandbox because Vite could not bind `127.0.0.1:5173`; reran with approved escalation for local server binding.
- The full `npm run test:e2e:smoke -- tests/smoke/jigsaw-solo.spec.ts` command currently appends the whole smoke set plus the requested spec. It failed before exercising this feature in several jigsaw tests because `createDocument(..., {pieceCount})` still looks for an old `Number of pieces` select, while the current jigsaw creator uses `Shapes across` and related sliders. I did not refactor the generic helper in this task; the new feature test avoids that stale path by using the default 12-piece creator setup.

## Revision: Pinch Zoom Instead Of +/- Buttons

- Replaced the explicit zoom out / zoom in header buttons with two-pointer pinch zoom on the sub-board surface.
- Kept the reset/recenter button in the sub-board header.
- Updated the sub-board surface gesture handling so one pointer pans and two active pointers zoom around the pinch midpoint.
- Kept wheel events bubbling to the main board, as before.
- Updated the focused Playwright test to assert the zoom buttons are absent and to drive pinch zoom with synthetic touch pointer events.
- Validation after revision:
  - `npm exec tsc -- -p tsconfig.json --noEmit`: passed. The shell printed an SSH agent warning, but the command exited 0.
  - `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts -g "supports sub-board open-by-default"`: one run timed out during local-first startup before the feature UI loaded, then rerun passed.
  - `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts -g "contains jigsaw pieces|supports sub-board open-by-default"`: passed, 2 tests.
  - `npm exec vitest -- src/apps/jigsaw`: passed, 16 files / 233 tests.

## Revision: Cmd/Ctrl-Scroll Zoom For Sub-Boards

- Updated the root jigsaw wheel handler so ctrl/meta wheel events over an open sub-board surface zoom that sub-board before the main-board zoom branch runs.
- Zoom is anchored at the wheel pointer's local sub-board position.
- Regular wheel events over sub-boards still bubble into the existing main-board pan path.
- Updated the focused Playwright test to verify ctrl/cmd wheel changes the sub-board transform without changing the main board transform.
- Validation after revision:
  - `npm exec tsc -- -p tsconfig.json --noEmit`: passed. The shell printed an SSH agent warning, but the command exited 0.
  - `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts -g "supports sub-board open-by-default"`: passed.
  - `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts -g "contains jigsaw pieces|supports sub-board open-by-default"`: passed, 2 tests.
