# Research: Jigsaw Mobius Interaction Feedback

## Goal

Address the current `examples/react-crdt` jigsaw Mobius interaction issues:

- Dragging an outer piece over the board should remain an outer-space drag until drop. It should not be clipped by the board viewport, and mirror/render copies should not appear before drop.
- Dropping an outer piece onto the board should not flash back to the original outer shelf spot.
- Top/bottom Mobius border pieces should connect reliably.
- Dragging a mirror/back-side piece out of the board should keep the back-side image band, not render the original front image in a mirrored orientation.

## Relevant Files

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- `examples/react-crdt/src/style.css`
- `src/jigsaw/generate.ts`
- `src/jigsaw/index.test.ts`

There are already local modifications in the jigsaw files. I treated those as existing work and did not revert or change them.

## Current Drag/Render Flow

`JigsawPanel` tracks a `DragState` with `originSpace` and `previewSpace`. On pointer move, `previewSpace` switches immediately based on `torusPointerIsInside(event)`:

- `updateDrag` sets `previewSpace` to `'surface'` as soon as the pointer enters the torus/Mobius viewport.
- `renderedSurfacePlacedPositions` then includes drag positions when `drag.previewSpace === 'surface'`.
- Mobius surface rendering uses `mobiusPieceCopiesForRender`, which can render multiple copies and clips through `.jigsawTorusViewport { overflow: hidden; }`.

That means an outer shelf piece effectively transfers to the surface layer during hover, before the drop occurs. This explains both unwanted clipping and premature mirror/copy rendering.

## Issue 1: Premature Surface Ownership While Dragging

Likely cause:

- `JigsawPanel.tsx` line 427 computes `previewSpace` from current pointer location.
- Lines 264-266 add active drag positions to the surface render set whenever `previewSpace === 'surface'`.
- Lines 720-743 render Mobius surface pieces through `mobiusPieceCopiesForRender`, including mirror/back-side copies.
- CSS line 87 clips the surface viewport, so the dragged piece is clipped once rendered inside that layer.

Recommended direction:

- Add a separate notion of "drop target space" vs "render drag space".
- For drags that start in `originSpace === 'outer'`, keep the live drag rendered in the outer layer for the whole drag, even if the pointer is over the surface.
- Continue computing the drop target on `finishDrag` from `torusPointerIsInside(event)` so ownership transfers only on drop.
- For drags that start on the surface, keep current surface drag behavior unless product intent says surface pieces dragged outward should also remain surface-rendered until drop.

Implementation shape:

- Keep `previewSpace` or rename it to represent the drop target, but render active pieces using `drag.originSpace` for outer-origin drags.
- `positionsForDrag` may need a render-space parameter separate from final drop-space parameter.
- On drop, continue using `dropSpace` to compute `storedAnchorPosition` and snap candidates.

## Issue 2: Drop Flash Back To Outer Spot

Likely cause:

- During outer-to-surface drag, the piece is removed from `renderedUnplacedPositions` because it is active.
- On drop, `editor.dispatch(patches)` and `setDrag(null)` happen in the same handler.
- Until the CRDT state re-renders with the new stored surface position, `drag` is null. The piece can briefly become unplaced again and render from `localPositions`, which still contains the original shelf position.

Recommended direction:

- Add a short local commit/optimistic placement state for the just-dropped component, or delay clearing `drag` until the dispatched state is reflected.
- A simpler targeted fix is to update/remove the dropped pieces from `localLayout.positions` synchronously when they transfer to surface, before `setDrag(null)`.
- This should happen only for successful surface drops of previously unplaced/outer pieces, so reshuffle/local shelf layout remains stable for other pieces.

Test/verification target:

- A Playwright test or DOM-level interaction test should drag an outer piece over the Mobius viewport, drop it, and assert the active piece does not reappear at its original shelf coordinates between pointerup and the next committed render.

## Issue 3: Top/Bottom Mobius Border Connections

Current model:

- Rectangular Mobius generation creates bottom-to-top reflected seam edges in `src/jigsaw/generate.ts` lines 129-143.
- Neighbor offset calculation applies the reflected/wrapped transform in `neighborsFromSharedEdges` lines 477-507.
- Runtime layout propagates orientation through connected components in `examples/react-crdt/src/apps/jigsaw/jigsaw.ts` lines 235-265.
- Existing tests cover a 12-piece bottom-left to top-right Mobius seam and back-side horizontal snapping, but coverage is narrow.

Potential causes to verify:

- Snap candidate generation may be correct for one drag direction but not all top/bottom pair directions, especially when the dragged piece is already back-side oriented or stored as an outer flipped position.
- Outer-space Mobius seam snapping may be ambiguous: a top/bottom seam connection may require one piece to be rendered/flipped as the back side in the outer area, but local unplaced pieces start as unflipped front-side outer pieces.
- Voronoi Mobius seam generation has separate reflected-periodic logic and may not be covered for top/bottom user scenarios.

Recommended tests:

- Add table tests for all rectangular Mobius seam pairs for a 12-piece board: bottom col `c` connects to top col `cols - 1 - c` in both drag directions.
- For each seam pair, assert `snapCandidates` works with:
  - front-side bottom piece dragged to top-side displayed equivalent,
  - top-side piece dragged to bottom-side displayed equivalent,
  - anchor stored in surface logical coordinates,
  - anchor stored in outer coordinates with `flip: {x: true, y: false}`.
- Add at least one Voronoi Mobius seam snap regression using a generated board with a fixed seed and a neighbor whose `flip.x === true`.

Open detail:

- Need a concrete reproduction for "top/bottom border pieces aren't connecting properly": rectangular vs Voronoi, surface board vs outer shelf, and whether the stationary piece is already on the board.

## Issue 4: Dragging Mirror Piece Out Uses Front Image

Current state:

- Mobius surface rendering passes `mirrorX: copy.back` and `sourceBand: mobiusSourceBand(surfaceSize, copy.back)`.
- Pointer down records `data-piece-flip-x` and stores `drag.visualFlip`.
- Outer rendering passes `mirrorX: position.flip?.x === true`.
- Recent local changes preserve `flip` in `outerPosition` and component layout.

Remaining likely gap:

- The render path for outer/flipped pieces mirrors the canvas but does not pass a back-side `sourceBand`. Lines 765-787 pass `mirrorX`, but not `sourceBand`.
- `PieceCanvas` only uses the back-side half of a Mobius source image when `sourceBand` is provided.

Recommended direction:

- When rendering an outer Mobius piece with `position.flip?.x === true`, pass `sourceBand={mobiusSourceBand(surfaceSize, true)}` as well as `mirrorX`.
- For component pieces whose layout carries `flip`, use the piece-specific `position.flip` to choose the source band.
- Keep non-Mobius boards unchanged.

This likely completes the work started by the existing local modifications that preserve `flip` through drag and layout.

## Suggested Implementation Order

1. Add focused tests for Mobius seam snap/layout and flipped outer rendering behavior.
2. Split drag render space from drop target space in `JigsawPanel`.
3. Fix outer-to-surface drop flash by updating local shelf state or keeping an optimistic dropped position until the CRDT render lands.
4. Pass back-side source bands for flipped outer Mobius pieces.
5. Verify with `pnpm`/Vitest for jigsaw tests and a browser interaction pass against the Mobius board.

## Open Questions

- For an outer-origin drag hovering over the board, should snap previews be completely absent until drop, or should the piece only avoid mirror copies/clipping while still showing some board hover affordance?
    - I don't think we have snap previews?
- Should dragging a surface-origin piece toward the outer shelf remain surface-rendered until drop, or should only outer-origin drags get deferred ownership?
    - only outer drags get deferred ownership
- Does "top/bottom border pieces" refer to rectangular Mobius seam pieces, tabbed rectangular pieces, Voronoi pieces, or all Mobius seam pieces?
    - all mobius seam pieces
- For outer-space assembly of Mobius seam pieces, should users be expected to assemble using flipped/back-side pieces outside the board, or should seam joins only be valid once pieces are on the Mobius surface?
    - you should be allowed to place a piece on the board, pan to view the back-side piece, drag it outside the board, and snap it to another outside piece

## Verification Not Run

No tests were run for this research pass.
