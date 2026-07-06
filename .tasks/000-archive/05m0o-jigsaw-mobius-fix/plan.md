# Plan: Jigsaw Mobius Interaction Fixes

## Scope

Fix the Mobius jigsaw interactions in `examples/react-crdt` without changing the broader jigsaw app behavior for plane and torus boards.

Confirmed product decisions:

- Outer-origin drags should remain rendered as outer pieces until drop. Ownership transfers to the board only on drop.
- Surface-origin drags do not need deferred ownership.
- There are no snap previews to preserve or redesign.
- Top/bottom seam support should apply to all Mobius seam pieces: rectangular, tabbed rectangular, and Voronoi.
- A user should be able to place a piece on the Mobius board, pan to its back-side copy, drag that back-side copy outside the board, and snap it to another outside piece.

## Phase 1: Lock Down Mobius Geometry And Snap Expectations

Add focused regression tests before changing behavior.

Tests to add or expand:

- Rectangular Mobius seam table:
  - Generate a 12-piece Mobius board.
  - For each bottom-column piece `c`, assert it neighbors the reflected top-column piece `cols - 1 - c`.
  - Assert the relation is reciprocal and carries `flip: {x: true, y: false}`.
  - Assert `snapCandidates` succeeds in both drag directions across the seam.

- Tabbed rectangular Mobius seam:
  - Generate a fixed-seed tabbed Mobius board.
  - Run the same seam neighbor and snap checks.
  - Keep geometry assertions limited to connection behavior, not exact tab control points.

- Voronoi Mobius seam:
  - Generate a fixed-seed Voronoi Mobius board.
  - Find one or more neighbor relations where `flip.x === true`.
  - Assert reciprocal connection metadata.
  - Assert `snapCandidates` succeeds when pieces are positioned at their logical Mobius seam equivalents.

- Outer back-side assembly:
  - Build a state where a Mobius seam/back-side piece is stored outside the board with `outer: true` and `flip: {x: true, y: false}`.
  - Assert `positionsForComponent` preserves piece-specific flip metadata for connected components.
  - Assert `snapCandidates` allows that flipped outer piece to snap to a compatible outside piece.

Expected files:

- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- Potentially `src/jigsaw/index.test.ts` if generator-level seam metadata is insufficiently covered.

## Phase 2: Separate Drag Render Space From Drop Target Space

Update `JigsawPanel` so outer-origin drags do not move into the surface render layer while hovering over the board.

Implementation steps:

- Keep tracking the pointer's current drop target from `torusPointerIsInside(event)`.
- Add a helper or derived value for drag render space:
  - If `drag.originSpace === 'outer'`, render in `'outer'`.
  - Otherwise render using the current surface behavior.
- Use the render space when computing `dragPositions` for display.
- Continue using the actual drop space in `finishDrag` for:
  - `positionsForDrag(drag, dropPointer, dropSpace)`
  - `snapSpace`
  - `storedAnchorPosition`
  - snap distance function selection.

Acceptance checks:

- Dragging an outer piece over the Mobius viewport does not render Mobius mirror copies before drop.
- The dragged outer piece is not clipped by `.jigsawTorusViewport`.
- Surface-origin dragging keeps existing behavior.

Expected file:

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`

## Phase 3: Remove Outer-To-Surface Drop Flash

Prevent dropped outer pieces from briefly reappearing at their old shelf positions before the dispatched state is reflected.

Implementation steps:

- On a successful outer-origin drop to the surface, synchronously remove every dragged component piece from `localLayout.positions` before clearing `drag`.
- Keep this scoped to pieces that are transferring out of outer/local shelf space.
- Preserve existing local positions for failed/canceled drags and outer-to-outer drags.
- Ensure connected dragged components remove all component members from local shelf layout, not just the anchor.

Acceptance checks:

- Dropping an outer piece onto the Mobius board does not flash at its original outer spot.
- Canceling a drag keeps the original local shelf position.
- Reshuffle still affects only unplaced pieces.

Expected file:

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`

## Phase 4: Render Back-Side Source Bands For Flipped Outer Pieces

Complete the back-side visual behavior for mirror pieces dragged out of the board.

Implementation steps:

- When rendering an outer Mobius piece whose position has `flip.x === true`, pass:
  - `mirrorX={true}`
  - `sourceBand={mobiusSourceBand(surfaceSize, true)}`
- Apply this to both outer placed pieces and unplaced/local pieces.
- Keep plane and torus rendering unchanged.
- If a connected outer component has mixed piece orientations, use each rendered piece's own `position.flip`, not only the dragged anchor's visual flip.

Acceptance checks:

- Dragging a back-side Mobius copy out of the board keeps the back-side image content.
- Flipped outer pieces remain mirrored and use the correct half of uploaded or stock Mobius source images.
- Front-side outer pieces still use the front image band.

Expected file:

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`

## Phase 5: Verify Interactions In Browser

Run automated tests and one browser pass against the Mobius board.

Commands:

- Run the focused jigsaw unit tests, likely with `npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts` from `examples/react-crdt` or the repo's existing equivalent.
- Run generator tests if `src/jigsaw/index.test.ts` changed.
- Start the React example dev server.
- Use Playwright or the in-app browser to verify:
  - Outer piece hover over Mobius board remains outer-rendered.
  - Drop onto board has no visible shelf flash.
  - Back-side copy dragged outside uses back-side image content.
  - Outside back-side piece can snap to another compatible outside piece.
  - Top/bottom Mobius seam pieces connect for rectangular/tabbed/Voronoi boards where practical.

## Risks And Notes

- There are already local jigsaw modifications in the worktree. Preserve them unless the implementation proves they are the direct cause of a failing test.
- The existing `flip` propagation changes appear aligned with the desired back-side-outside behavior, so the implementation should build on that rather than replacing it.
- The hardest part is likely keeping three concepts distinct:
  - original drag source,
  - live render layer,
  - final drop target.
- Avoid broad CSS changes to clipping. The goal is to keep outer-origin drags out of the clipped surface layer, not make the board viewport overflow.
