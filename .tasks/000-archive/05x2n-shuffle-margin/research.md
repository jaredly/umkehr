# Research: Jigsaw Shuffle Preview Margin

## Task

`examples/react-crdt`: current jigsaw piece shuffling crowds the board too much. Add a 10% margin around the "preview board location".

## Relevant Files

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsawPacking.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`

## Current Behavior

The shuffle entry points are local UI state updates, not CRDT document edits.

- Solo jigsaw calls `reshuffleJigsawBoardLocalLayout(current, editor.latest())` from `JigsawPanel.tsx`.
- Jigsaw Strangers calls the same helper from `JigsawStrangersPlaying.tsx`.
- Initial layout also uses the same local placement path through `createInitialJigsawBoardLocalLayout()`.

`JigsawBoard.tsx` computes local unplaced-piece positions with:

- `surfaceSizeForBoard(board)`, which is `board.surfaceSize ?? board.imageSize`.
- `arrangeLocalUnplacedPieces(board, pieces, surfaceSize, seed)`.
- `arrangeLocalUnplacedPieces(...)` delegates to `arrangeUnplacedPieces(...)` in `jigsaw.ts`.

The preview board location is effectively the logical rectangle from `{x: 0, y: 0}` to `{x: surfaceSize.width, y: surfaceSize.height}` before render padding is added. The solved preview image is rendered at that logical image/surface location, then shifted to canvas coordinates through `boardGeometry.imageOffset`.

`boardSpaceFor(...)` already adds render padding around the whole canvas using `max(pieceSize.width, pieceSize.height) * 1.45`, but that only gives the viewport/canvas room. It does not change the packing stage that shuffled pieces avoid.

`arrangeUnplacedPieces(...)` currently treats the passed stage as the exact forbidden rectangle:

- For boards under 120 pieces, `arrangeUnplacedPiecesBestFirstGrid(...)` generates border candidates around the stage and accepts candidates only when `rectOutsideStage(rect, stage)` is true.
- For boards with 120 or more pieces, `arrangeUnplacedPiecesPerimeterShelves(...)` fills shelves along the stage sides.
- Both paths place first-row pieces directly against the stage edge, so a piece can touch the preview rectangle with zero margin.

The packing metrics in `jigsawPacking.ts` also measure against this exact stage rectangle. Current tests assert pieces are outside `board.imageSize` and that border distance stays bounded, but they do not require any spacing from the preview rectangle.

## Recommended Implementation

Keep the core `arrangeUnplacedPieces(...)` semantics unchanged and add the 10% margin at the local-layout wrapper level. That matches the task wording: the margin is about the visual preview board location, not the generic packing primitive.

Add a small helper, probably in `jigsaw.ts` so it can be unit tested without importing React:

```ts
const shufflePreviewMarginRatio = 0.1;

export function arrangeUnplacedPiecesAroundPreviewStage(
    board,
    pieces,
    stage,
    seed,
    marginRatio = shufflePreviewMarginRatio,
) {
    const margin = {
        x: stage.width * marginRatio,
        y: stage.height * marginRatio,
    };
    const expandedStage = {
        width: stage.width + margin.x * 2,
        height: stage.height + margin.y * 2,
    };
    const arranged = arrangeUnplacedPieces(board, pieces, expandedStage, seed);
    return translatePositions(arranged, {x: -margin.x, y: -margin.y});
}
```

The important detail is the final translation. Passing only an enlarged stage would add space on the right and bottom, but not on the top and left. Expanding by `2 * margin` and translating results by `-margin` makes the avoided rectangle `[-margin.x, -margin.y]` through `[stage.width + margin.x, stage.height + margin.y]`, centered around the existing preview location.

Then update `JigsawBoard.tsx`:

- Replace the raw `arrangeUnplacedPieces(...)` call in `arrangeLocalUnplacedPieces(...)`.
- Keep `localUnplacedDisplayPieces(...)` in the same position so Mobius representative selection stays unchanged.
- This affects initial layout and reshuffle for both solo and strangers because both use `createInitialJigsawBoardLocalLayout()` and `reshuffleJigsawBoardLocalLayout()`.

## Test Notes

Focused unit coverage can live in `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`.

Useful assertions:

- The new helper is deterministic for the same seed.
- For each returned piece position, adding the margin offset back makes the piece outside the expanded stage, using existing `isPlacedPieceOutsideStage(...)`.
- Against the original stage, `pieceBorderDistanceFromStage(...)` is at least the expected margin floor, likely `Math.min(stage.width, stage.height) * 0.1` if the implementation uses independent x/y margins.
- Existing `arrangeUnplacedPieces(...)` tests can remain unchanged if the core function keeps its current contract.

Run the focused suite after implementation:

```sh
npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts
```

from `examples/react-crdt`.

## Open Questions

1. Should "10% margin" mean 10% of each axis independently (`width * 0.1`, `height * 0.1`), or 10% of a single dimension such as the shorter side? I recommend independent x/y margins because the preview location is a rectangle.
    - 10% of shortest side
2. Should the margin apply to initial layout as well as the Reshuffle button? I recommend yes; both use the same shuffle placement path and both can crowd the preview.
    - both
3. Should torus and Mobius boards use `surfaceSizeForBoard(board)` for the margin rectangle? I recommend yes because their preview surface is based on `surfaceSize`, not always `imageSize`.
    - yes
4. Should direct callers of `arrangeUnplacedPieces(...)` also get the margin? I recommend no for the first pass; keep the primitive exact and add a named preview-stage helper for UI shuffle behavior.
    - could we add a margin param to that fn?
5. Should the 10% ratio be hard-coded or configurable? The task asks for a fixed margin, so a named constant is enough unless future UX controls are expected.
    - hard coded is fine
