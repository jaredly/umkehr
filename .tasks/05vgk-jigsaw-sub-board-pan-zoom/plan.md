# Plan: Jigsaw Sub-Board Pan And Zoom Tweaks

## Decisions

- Cap each expanded sub-board panel at `800px`, not the whole dock.
- Use a fixed smaller default sub-board zoom.
- Remember each sub-board's pan and zoom in local React state while the session is alive, including after close/reopen.
- Use pinch zoom on the sub-board surface instead of zoom out / zoom in buttons.
- Keep a compact reset/recenter control in each sub-board header.
- Do not add mouse-wheel zoom for sub-boards. Wheel gestures over a sub-board should continue to pan the main board.

## Phase 1: Local Viewport State

Update `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`.

- Add a `JigsawSubBoardViewport` type with `panX`, `panY`, and `zoom`.
- Extend `JigsawSubBoardLocalState` with `viewports: Record<string, JigsawSubBoardViewport>`.
- Update `createInitialJigsawSubBoardLocalState()` to initialize `viewports: {}`.
- Add constants for sub-board viewport behavior:
  - fixed default zoom, likely `0.55`
  - min zoom
  - max zoom
  - zoom step factor
- Add helper functions:
  - `defaultSubBoardViewport()`
  - `subBoardViewportFor(localState, id)`
  - `clampSubBoardZoom(zoom)`
  - `updateSubBoardViewport(id, updater)`
- Keep helper fallbacks tolerant of missing `viewports` so tests or older mocks shaped as `{openIds, height}` do not crash during render.

## Phase 2: Create Opens New Boards

Update `createSubBoard()` in `JigsawBoard.tsx`.

- Generate the new sub-board id as today.
- Dispatch the existing `addSubBoardPatch(...)`.
- Immediately call `openSubBoard(id)`.
- Rely on existing `openSubBoard` behavior to preserve `maxOpenSubBoards`.
- Do not reset a previously remembered viewport when reopening an existing board.

## Phase 3: Render Transformed Sub-Board Canvas

Update `JigsawSubBoardDock` in `JigsawBoard.tsx`.

- Pass each open sub-board's local viewport into the panel render.
- Wrap rendered pieces in a new `.jigsawSubBoardCanvas` element inside `.jigsawSubBoardSurface`.
- Apply `transform: translate(...) scale(...)` to the inner canvas.
- Set `transform-origin: 0 0`.
- Add CSS variables to `.jigsawSubBoardSurface` for grid offset based on `panX` and `panY`.
- Keep `.jigsawSubBoardSurface` as the clipped viewport and registered drop target.

Update `examples/react-crdt/src/style.css`.

- Add `.jigsawSubBoardCanvas` absolute positioning.
- Update `.jigsawSubBoardSurface` background positioning to use sub-board grid CSS variables.
- Make sure transformed pieces remain clipped by the surface.

## Phase 4: Pointer Math And Drag/Drop

Update `pointerToSubBoard(event, id)` in `JigsawBoard.tsx`.

- Convert pointer coordinates from screen pixels into logical sub-board coordinates:
  - subtract the surface rect origin
  - subtract the sub-board viewport pan
  - divide by the sub-board viewport zoom
- Keep stored CRDT positions unchanged, still using `subBoardPosition(id, point)`.
- Verify sub-board snapping stays unchanged because `jigsaw.ts` continues to work in logical coordinates.

## Phase 5: Sub-Board Pan Interaction

Add click-drag panning for empty sub-board surface space.

- Start pan only on primary left-button pointer down.
- Prevent default and stop propagation on sub-board surface pan.
- Use pointer capture on the surface.
- Store pan deltas in screen pixels.
- Update only the target sub-board viewport.
- Do not let surface panning start when a piece begins drag; existing piece pointer handling should continue to stop propagation.
- Preserve existing drag/drop across board, surface, outer, and sub-board targets.

## Phase 6: Pinch Zoom And Reset Control

Add pinch zoom to each expanded sub-board surface and keep reset in the header.

- Use one active pointer on the sub-board surface for pan.
- Use two active pointers on the sub-board surface for pinch zoom.
- Zoom around the pinch midpoint so the view follows the gesture.
- Keep a compact reset/recenter button with `aria-label="Reset sub-board view"`.
- Stop pointer down propagation on the reset control.
- Clamp zoom to configured min/max.
- Reset should restore `{panX: 0, panY: 0, zoom: defaultSubBoardZoom}` for that sub-board.
- Keep wheel events unhandled by the sub-board surface so wheel gestures over the panel continue to reach the main board behavior.

## Phase 7: Max Width Styling

Update `examples/react-crdt/src/style.css`.

- Cap each expanded panel at `800px`.
- For one open board, center a single `minmax(0, 800px)` track.
- For two open boards, use `repeat(2, minmax(0, 800px))`.
- Preserve narrow viewport behavior by allowing tracks to shrink below `800px`.
- Re-check mobile media rules so the two-column layout does not overflow.

## Phase 8: Test Updates

Update `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`.

- Add or extend a sub-board UI smoke test that:
  - creates a jigsaw document
  - clicks `New sub-board`
  - asserts the new sub-board panel is visible immediately
  - asserts each expanded panel width is no more than `800px`
  - drags a piece into the sub-board
  - pinch-zooms the sub-board surface and verifies the sub-board canvas transform changes
  - drags empty sub-board surface space and verifies the sub-board canvas transform changes
  - clicks reset and verifies the transform returns to the default view
  - wheels over the sub-board and verifies the main board canvas transform changes, because wheel still pans the main board

Update unit/component tests only if type or mock changes require it.

- Update `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx` mock state to include `viewports: {}` if TypeScript or test runtime requires it.
- Leave `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts` unchanged unless new exported helpers are added.

## Phase 9: Verification

Run focused checks from `examples/react-crdt`:

```sh
npm exec vitest -- src/apps/jigsaw
npm run test:e2e:smoke -- tests/smoke/jigsaw-solo.spec.ts
```

Manual/visual checks worth doing after tests:

- create one sub-board and confirm it opens immediately
- create a second and third sub-board and confirm only the latest two are open
- close and reopen a sub-board and confirm its local pan/zoom is remembered
- drag pieces into, within, and out of a zoomed/panned sub-board
- verify wheel over the sub-board still pans the main board
- check desktop and narrow viewport panel widths
