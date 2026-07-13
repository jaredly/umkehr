# Research: Jigsaw Doubletap To Sub-board

## Goal

When at least one sub-board is open in the jigsaw board, doubletapping a piece on the main board should move it into an open sub-board. The destination should avoid overlapping pieces that are already in that sub-board.

## Current Code Shape

Relevant files:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsawPacking.ts`
- `examples/react-crdt/src/apps/jigsaw/schema.ts`
- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`
- `examples/react-crdt/src/style.css`

The document model already supports sub-board placement. `Coord` has optional `subBoardId`, and `JigsawState` has shared `subBoards` metadata (`schema.ts`). `subBoardPosition(id, point)` stores `{x, y, subBoardId}` and `placementSpaceForPosition(...)` classifies that as `subBoard` (`jigsaw.ts`).

`JigsawBoard.tsx` already implements drag-to-sub-board:

- The placement target union includes `{kind: 'subBoard'; id: string}`.
- `targetForPointer(...)` chooses the topmost open sub-board under the pointer.
- `pointerToSubBoard(...)` converts screen coordinates into sub-board logical coordinates using that sub-board's pan/zoom.
- `finishDrag(...)` projects the drag, computes snap candidates in the drop target, and stores the authority piece with `positionPatch(latest, authorityPiece, subBoardPosition(id, authorityPosition))`.
- After dragging from the main board into a surface/sub-board, it removes local unplaced layout entries with `removeLocalPositions(...)`.

Sub-boards are rendered by `JigsawSubBoardDock`. Open/closed state, dimensions, placement, and viewport pan/zoom are local UI state. Shared game state only stores the sub-board definitions and piece positions. Up to two sub-boards can be open at once (`maxOpenSubBoards = 2`).

Pieces are rendered through `renderPiece(...) -> JigsawPieceView -> JigsawPieceSvg`. The actual hit target is `.jigsawPieceHit`, an SVG path that calls `onPointerDown(piece, event)`. There is currently no click, double-click, or doubletap handler; pointer-down immediately starts the drag path.

## Important Existing Semantics

Piece movement is component-aware. If a piece is connected to other pieces, dragging it moves the connected component, and storing one authority position lets `buildPuzzleLayout(...)` derive positions for the whole component. A doubletap jump should probably follow this existing behavior rather than splitting connections.

Pieces can be in several render spaces:

- `unplaced`: local-only staged pieces on the main canvas.
- `plane`: normal flat jigsaw board placement.
- `surface`: torus/mobius in-image placement.
- `outer`: torus/mobius outer shelf placement.
- `subBoard`: rendered in a sub-board overlay.

The task says "piece on the main board", so the first implementation should only jump pieces whose current projected space is not `subBoard`. Sub-board-rendered pieces should not doubletap back into a sub-board.

## Recommended Implementation

Add a small jump command inside `JigsawBoard` rather than changing the document model.

Suggested shape:

```ts
function jumpMainBoardPieceToOpenSubBoard(piece: number) {
    if (readOnly) return;
    const targetSubBoardId = latestOpenSubBoardId();
    if (!targetSubBoardId) return;
    if (layout.pieceSpaces.get(piece) === 'subBoard') return;

    const latest = editor.latest();
    const latestProjection = projectJigsawBoard(board, latest, {
        positionVersions,
        localPositions,
    });

    const placement = findNonOverlappingSubBoardPlacement(...);
    if (!placement) return;

    editor.dispatch(positionPatch(latest, placement.authorityPiece, subBoardPosition(targetSubBoardId, placement.position)));
    updateLocalLayout((current) => removeLocalPositions(current, placement.movedPieces));
    suppressLocalMoveAnimation();
}
```

Target sub-board choice should probably be `subBoardLocalState.openIds.at(-1)`: `openSubBoard(...)` moves an id to the end, so this means "the most recently opened/focused visible sub-board". Filter this through the current shared `subBoardIds` set and the surface refs to avoid stale ids.

The command should use the latest projection rather than only the render-time projection so it does not place against stale CRDT state. Existing `finishDrag(...)` follows the same pattern.

## Doubletap Detection

Lowest-risk route: implement a pointer-based tap tracker in `JigsawBoard` and pass a doubletap callback through `JigsawPieceView`.

Why not rely only on React `onDoubleClick`:

- The current piece handler calls `preventDefault()` during `pointerdown`, which can interfere with generated mouse/click events.
- The requirement says doubletap, and mobile/touch behavior is more reliable with explicit pointer tracking than `dblclick`.

Recommended behavior:

- Track the last completed tap: piece id, pointer type, client point, timestamp, and whether the pointer moved beyond a small threshold.
- Consider a doubletap when the same piece receives a second short tap within roughly 300-400 ms and within roughly 20-30 CSS px.
- Only fire for primary button / primary pointer.
- Do not fire while an actual drag occurred.

The cleanest place to finalize a tap is `finishDrag(...)`, because it already owns pointer-up and knows the drag origin/target. It can compare the final screen delta to the initial pointer position if `DragState` is extended with a `startClient` point. If that is too invasive, a first pass can track pointer-downs in `handlePiecePointerDown`, but then a first tap still runs the current drag flow.

`renderPiece(...)` knows the render layer (`outer`, `torus`, or `panel`), so it can pass a boolean like `canJumpToSubBoard={layer !== 'panel'}`. This avoids jumping a piece already rendered inside a sub-board.

## Non-overlap Placement

Add a pure helper that can be unit tested. It can live in `jigsaw.ts` if it only depends on board geometry, projected positions, and a preferred point. UI-specific visible-rect calculation can stay in `JigsawBoard.tsx`.

Suggested helper responsibilities:

1. Accept the board, the moving component pieces with offsets from an authority piece, occupied sub-board pieces, and a preferred authority position.
2. Generate candidate authority positions in a deterministic spiral/grid around the preferred position.
3. For each candidate, compute candidate rects with `rectForPiece(...)`.
4. Reject the candidate when any candidate rect overlaps any occupied rect using `rectsOverlap(...)`.
5. Return the first candidate.

Use a conservative rectangular overlap check for the first version. `jigsawPacking.ts` also has polygon overlap helpers if visual packing needs to be tighter later, but the rectangle check is simple and guarantees no visible bounding-box collision.

Preferred position should be the visible center of the target sub-board surface:

```ts
const surfaceRect = subBoardSurfaceRefs.current.get(id)?.getBoundingClientRect();
const subViewport = subBoardViewportFor(subBoardLocalState, id);
const preferred = {
    x: (surfaceRect.width / 2 - subViewport.panX) / subViewport.zoom,
    y: (surfaceRect.height / 2 - subViewport.panY) / subViewport.zoom,
};
```

Then adjust from preferred rect center to the authority piece's logical position, because jigsaw positions are piece-center/layout points and `rectForPiece(...)` applies each piece's bounds.

For connected components, compute offsets from the authority piece using the latest rendered/projected positions, then test the whole component as one moving shape. Dispatch only the authority position, matching the existing drag model.

If no free candidate is found inside a modest visible-area search, keep expanding the spiral. The sub-board logical canvas is effectively unbounded, so the helper can always find a non-overlapping slot if it has a sane iteration cap and a fallback that walks outward by max piece size.

## Snap Behavior

Do not create snap connections during doubletap jump in the first pass.

Drag-to-sub-board can snap because the user explicitly drops near another piece. Auto-placement is trying to avoid overlap, not infer a puzzle connection. A jump that unexpectedly connects pieces would be harder to explain and harder to test. Users can still drag within the sub-board to snap intentionally.

## Test Plan

Add focused coverage in `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`:

- Create a jigsaw document.
- Click `New sub-board`.
- Doubletap a visible main-board piece.
- Assert the piece appears under `.jigsawSubBoardSurface`.
- Doubletap a second main-board piece.
- Assert both pieces appear in the sub-board and their bounding boxes do not overlap.
- Assert the main `.jigsawCanvas` no longer has the jumped pieces as unplaced pieces.

If a pure placement helper is added to `jigsaw.ts`, add unit tests near `jigsaw.test.ts` for:

- Preferred position is used when no occupied rects exist.
- A colliding preferred position chooses the nearest non-overlapping candidate.
- Multiple occupied pieces are avoided.
- A multi-piece moving component is tested as a whole.

Suggested verification commands:

```sh
npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts
npm run test:e2e:smoke -- tests/smoke/jigsaw-solo.spec.ts
```

## Risks

- Pointer/doubletap detection can conflict with the current "pointer-down starts drag immediately" behavior. Tracking completed short taps in `finishDrag(...)` should keep drag behavior intact.
- If two sub-boards are open, target selection is a product decision. `openIds.at(-1)` is deterministic but may not match user intent in every layout.
- Rectangle-based overlap is conservative for tabbed pieces and may leave more whitespace than necessary.
- Moving a connected component by doubletapping one piece follows existing drag semantics, but the task wording says "a piece"; this should be confirmed.
- For torus/mobius boards, "main board" includes outer pieces and surface pieces. The implementation should either support all non-sub-board spaces or intentionally limit to visible main-canvas pieces.

## Open Questions

- If two sub-boards are open, should doubletap target the most recently opened sub-board, the visually nearest sub-board, or a selected/active sub-board?
    - visually nearest
- Should doubletapping a connected piece move the whole connected component, matching drag behavior, or should this action be limited to single-piece components?
    - yes whole component
- Should doubletap work for pieces placed on torus/mobius surfaces, or only for unplaced/outer main-canvas pieces?
    - yes
- Should a piece already in one sub-board be doubletappable into another open sub-board, or is the action strictly main-board to sub-board?
    - just from main board
- Is a conservative no-bounding-rect-overlap placement acceptable, or should placement use exact polygon overlap so pieces can sit closer together?
    - bounding rect is fine
