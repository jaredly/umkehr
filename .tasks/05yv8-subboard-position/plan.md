# Plan: Draggable Jigsaw Sub-board Positions

## Decisions

- Sub-board panel positions remain local-only UI state, matching the current placement persistence model.
- Replace the six placement choices with arbitrary viewport-local positions plus four corner snap states.
- Legacy `top-center` and `bottom-center` placements migrate to `top-left` and `bottom-left`.
- Closed sub-board pills should also be draggable.
- Snapped panels and pills should stay anchored to their snapped corner during resize and viewport resize.
- Use a fixed corner snap threshold.
- Add a dedicated drag grip in the sub-board header instead of making the title input itself the drag handle.
- The minimap and floating jigsaw viewport action buttons should avoid sub-board panels/pills.

## Phase 1: Local State And Persistence

Goal: replace placement enum state with persisted frames without changing shared CRDT document data.

1. Update `JigsawSubBoardLocalState` in `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`.
   - Replace `placements: Record<string, JigsawSubBoardPlacement>` with `frames: Record<string, JigsawSubBoardFrame>`.
   - Add `JigsawSubBoardSnap = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'`.
   - Add `JigsawSubBoardFrame = {x: number; y: number; snap?: JigsawSubBoardSnap | null}`.
   - Keep `dimensions`, `viewports`, `openIds`, and legacy `height`.

2. Add parsing/clamping helpers.
   - Parse only finite numeric `x/y`.
   - Accept only the four snap strings.
   - Clamp arbitrary frames to the current viewport at render time, because viewport dimensions are not available at localStorage parse time.

3. Bump local UI storage to v3.
   - Save `frames` instead of `placements`.
   - Load v3 first.
   - If no v3 state exists, try the existing v2 storage key and migrate:
     - `bottom-left` -> `snap: 'bottom-left'`
     - `bottom-right` -> `snap: 'bottom-right'`
     - `top-left` -> `snap: 'top-left'`
     - `top-right` -> `snap: 'top-right'`
     - `bottom-center` -> `snap: 'bottom-left'`
     - `top-center` -> `snap: 'top-left'`
   - Preserve v2 `openIds` and `dimensions`.

4. Update test mocks.
   - `JigsawStrangersPlaying.test.tsx` currently mocks `createInitialJigsawSubBoardLocalState` with `placements`; update it to `frames`.

## Phase 2: Frame Geometry

Goal: centralize viewport-local frame math so render, drag, resize, snap, and tests use the same behavior.

1. Add pure helpers in `JigsawBoard.tsx`.
   - `defaultSubBoardFrame(...)`
   - `subBoardFrameFor(localState, id, context)`
   - `displayedSubBoardFrameFor(frame, dimensions, viewportSize)`
   - `cornerSnapFrame(snap, dimensions, viewportSize, inset)`
   - `nearestSubBoardSnap(frame, dimensions, viewportSize, threshold)`
   - `clampSubBoardFrame(frame, dimensions, viewportSize, inset)`

2. Use viewport-local CSS pixels.
   - `x/y` represent top-left coordinates inside `.jigsawSubBoardOverlays`.
   - Snapped frames store the snap corner and derive top-left during display.
   - Unsnapped frames store the top-left directly and clamp into the viewport.

3. Use a fixed threshold.
   - Start with `40` CSS pixels unless implementation testing shows it feels too sticky or too hard to hit.
   - Compare final top-left to each corner snap top-left.

4. Pick initial frames deterministically.
   - First unknown sub-board defaults to `bottom-left`.
   - Additional unknown sub-boards choose a free corner when possible.
   - If all corners are occupied, stagger from `bottom-left` and clamp inside the viewport.
   - Include both open panels and closed pills when deciding whether a corner is occupied.

## Phase 3: Overlay Rendering And CSS

Goal: remove placement groups/dropdown UI and render panels/pills as draggable absolute overlays.

1. Remove placement-specific code.
   - Delete `JigsawSubBoardPlacement`, `jigsawSubBoardPlacements`, placement labels, `JigsawPlacementIcon`, `renderPlacementMenu(...)`, `setSubBoardPlacement(...)`, and placement menu state/effects.
   - Delete `groupedSubBoardEntries(...)`, `subBoardLayoutFlagsFor(...)`, and `openSubBoardPanelCountsByPlacement(...)` if no longer used.
   - Remove `setPlacement` from `JigsawSubBoardDock` props.

2. Render entries directly.
   - Iterate through `sortedSubBoards`.
   - For each id, render either an open panel or closed pill at its displayed frame.
   - Add inline `left`, `top`, `width`, `height`, and `zIndex` styles.
   - Replace `data-sub-board-placement` with `data-sub-board-snap` when a frame is snapped.

3. Preserve stacking behavior.
   - Use `openIds` ordering to make recently opened or recently dragged panels appear above older panels.
   - Bring a panel/pill to front when its drag starts.

4. Update CSS.
   - Keep `.jigsawSubBoardOverlays` as an absolute full-viewport layer with `pointer-events: none`.
   - Make `.jigsawSubBoardPanel` and `.jigsawSubBoardPill` `position: absolute; pointer-events: auto`.
   - Remove `.jigsawSubBoardPlacementGroup` and all placement-specific selectors.
   - Add a compact drag grip style in `.jigsawSubBoardHeader`.
   - Remove `.jigsawSubBoardPlacementControl` and `.jigsawSubBoardPlacementMenu` styles.

## Phase 4: Dragging Panels And Pills

Goal: allow users to drag open panels by the header grip and closed pills directly.

1. Add a panel/pill drag gesture in `JigsawSubBoardDock`.
   - Track id, pointer id, start pointer, start displayed frame, pointer offset, and whether the target is panel or pill.
   - Use `dockRef.current.getBoundingClientRect()` to convert client coordinates to overlay-local coordinates.
   - Stop propagation and prevent default so viewport panning does not start.
   - Capture and release the pointer.

2. Add a dedicated header grip.
   - The grip starts panel drag.
   - Header buttons and the title input should keep their current interactions.
   - The grip should have an accessible label such as `Move sub-board`.

3. Make closed pills draggable.
   - Dragging a pill updates that sub-board's frame without opening it.
   - Clicking a pill without meaningful movement still opens it.
   - Use a small movement threshold so click and drag do not conflict.

4. Persist on drag end.
   - During drag, render from a temporary preview frame for responsiveness.
   - On pointer up/cancel, clamp, snap if within threshold, and write the frame to local state.

## Phase 5: Resize Behavior

Goal: keep resizing useful after placement stops being edge-based.

1. Replace placement-based resize corners.
   - Snapped panels resize from the corner opposite the snap corner so the snapped corner stays anchored.
   - Unsnapped panels use the bottom-right handle and keep top-left fixed.

2. Update resize math.
   - Compute the displayed frame and displayed dimensions at resize start.
   - On move, update dimensions and, for anchored snapped resizing, recompute the frame from the snap corner.
   - Clamp dimensions to the viewport minus insets.
   - Clamp unsnapped frames after dimension changes so the panel remains visible.

3. Simplify dimension limits.
   - Remove width sharing by placement group.
   - Remove top/bottom split-height reservation.
   - Keep min/max dimensions and viewport clamps.

4. Verify sub-board surface gestures still work.
   - Surface panning/zooming should remain attached to `.jigsawSubBoardSurface`.
   - Header/pill dragging should not interfere with piece drag/drop into the sub-board surface.

## Phase 6: Minimap And Floating Control Avoidance

Goal: keep the minimap and viewport action buttons usable when panels can be placed anywhere.

1. Compute occupied overlay rectangles.
   - Include visible open panels and closed pills.
   - Use displayed frames and displayed dimensions.

2. Move the minimap away from occupied rectangles.
   - Prefer its existing bottom-right location.
   - If that overlaps a panel/pill, try other corner candidates or shift along the edge until clear.
   - Clamp inside the viewport.
   - Expose the chosen position through CSS variables or inline style on `JigsawMinimap`.

3. Move `.jigsawViewportControls` away from occupied rectangles.
   - Prefer the existing top-right location.
   - Avoid overlap with panels/pills and the minimap.
   - Use CSS variables or inline style for `top/right` or `left/top`.

4. Remove the old bottom-right-only minimap inset.
   - Delete `bottomRightSubBoardInset`, `hasBottomRightSubBoards`, and `.jigsawViewport.hasBottomRightSubBoards .jigsawMinimap` once dynamic avoidance replaces them.

## Phase 7: Tests

Goal: update smoke coverage around the visible behavior and remove placement-menu assumptions.

1. Update existing sub-board smoke tests.
   - Remove `chooseSubBoardPlacement(...)`.
   - Replace `expectNearPlacement(..., placement)` with helpers that inspect frames, snap corners, and viewport containment.
   - Update selectors that rely on `data-sub-board-placement`.

2. Add drag coverage.
   - New sub-board opens without a `Sub-board placement` button.
   - Dragging the header grip moves the panel to an arbitrary location.
   - Dragging near at least `bottom-left` and `top-right` snaps to those corners.
   - Reload preserves the snapped/arbitrary frame.

3. Add closed pill coverage.
   - Close a sub-board.
   - Drag the pill to a new location.
   - Verify click still reopens it.
   - Verify the reopened panel uses the pill's frame.

4. Add multi-board coverage.
   - Creating two open sub-boards should not place them in the exact same frame by default.
   - Dragging one over another should put the dragged one on top.
   - Doubletap/command-click nearest-sub-board targeting should still use the visually nearest open surface after panels are moved.

5. Add resize and avoidance coverage.
   - Resize a snapped panel and verify it remains anchored to the snap corner.
   - Resize an unsnapped panel and verify it remains inside the viewport.
   - Move panels near bottom-right/top-right and verify the minimap and viewport action buttons do not overlap them.

## Phase 8: Verification

Run focused checks from `examples/react-crdt`:

```sh
npm run build
npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts
```

If the implementation touches shared jigsaw helpers or broader projection behavior, also run:

```sh
npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts
```

## Implementation Notes

- Keep all frame state local. Do not change `schema.ts`, `jigsaw.ts` piece-position semantics, or CRDT sync for this task.
- Prefer pure frame helpers with small inputs over scattering geometry in render code.
- Preserve existing sub-board piece behavior: drag/drop, doubletap-to-nearest-sub-board, command-click jump, pan, zoom, and reset should continue to work.
- Be careful with pointer event ordering: panel drag, pill click, viewport pan, sub-board surface pan, resize, and piece drag all share the same overlay.
- Existing tests currently encode the six-placement model. Expect most test churn in `jigsaw-solo.spec.ts`.
