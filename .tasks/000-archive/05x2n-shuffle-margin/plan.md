# Plan: Jigsaw Shuffle Preview Margin

## Decisions From Research

- Use a fixed margin equal to 10% of the preview stage's shortest side.
- Apply the margin to both initial local layout and the Reshuffle button.
- Use `surfaceSizeForBoard(board)` as the preview stage for plane, torus, and Mobius boards.
- Add the margin as an optional parameter to `arrangeUnplacedPieces(...)`, defaulting to `0`, so existing callers preserve current behavior unless they opt in.

## Phase 1: Add Margin Support To Packing Entry Point

Goal: make the generic unplaced-piece arranger optionally avoid an expanded stage.

1. Update `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`.
2. Add a small exported constant/helper for the UI shuffle margin:
   - `const shufflePreviewMarginRatio = 0.1`
   - `export function shufflePreviewMarginForStage(stage: StageSize): number`
   - Return `Math.min(stage.width, stage.height) * shufflePreviewMarginRatio`, clamped to `0` for invalid sizes.
3. Extend `arrangeUnplacedPieces(...)` to accept an optional fifth argument:
   - `stageMargin = 0`
   - Treat it as an absolute logical-pixel margin.
4. If `stageMargin <= 0`, keep the current implementation exactly:
   - small boards use `arrangeUnplacedPiecesBestFirstGrid(...)`
   - large boards use `arrangeUnplacedPiecesPerimeterShelves(...)`
5. If `stageMargin > 0`:
   - create an expanded stage with `width + stageMargin * 2` and `height + stageMargin * 2`
   - call the existing grid/shelf algorithm against that expanded stage
   - translate every returned position by `{x: -stageMargin, y: -stageMargin}`
6. Keep `arrangeUnplacedPiecesBestFirstGrid(...)` and `arrangeUnplacedPiecesPerimeterShelves(...)` semantically unchanged. They should continue to pack against the exact stage passed to them.

## Phase 2: Wire Local Jigsaw Layout To The Margin

Goal: make initial shuffle and reshuffle keep pieces away from the preview board location.

1. Update `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`.
2. Import `shufflePreviewMarginForStage` from `./jigsaw`.
3. In `arrangeLocalUnplacedPieces(...)`, compute:
   - `const previewMargin = shufflePreviewMarginForStage(surfaceSize)`
4. Pass `previewMargin` as the fifth argument to `arrangeUnplacedPieces(...)`.
5. Keep `localUnplacedDisplayPieces(board, pieces, seed)` exactly where it is so Mobius display-side selection remains unchanged.
6. No direct changes should be needed in `JigsawPanel.tsx` or `JigsawStrangersPlaying.tsx`; both already flow through `createInitialJigsawBoardLocalLayout()` and `reshuffleJigsawBoardLocalLayout()`.

## Phase 3: Add Focused Unit Coverage

Goal: prove the margin behavior without disturbing the current exact-stage packing contract.

1. Update imports in `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts` to include `shufflePreviewMarginForStage`.
2. Add tests near the existing packing tests.
3. Test the helper:
   - `{width: 720, height: 540}` returns `54`
   - invalid or zero dimensions return `0`
4. Test `arrangeUnplacedPieces(...)` with a margin:
   - use a small board, e.g. 12 pieces
   - compute `stage = board.imageSize`
   - compute `margin = shufflePreviewMarginForStage(stage)`
   - call `arrangeUnplacedPieces(board, pieces, stage, seed, margin)`
   - assert deterministic output for the same seed
   - assert every piece has `pieceBorderDistanceFromStage(board, piece, position, stage) >= margin - epsilon`
   - assert there are no overlap violations with `packingMetricsForPositions(board, positions, stage)`
5. Add one large-board check, likely 120 pieces, to prove the perimeter-shelf path also respects the margin.
6. Leave existing `arrangeUnplacedPieces(...)` tests using four arguments unchanged; they should continue to validate exact-stage behavior and guard against accidental global changes.

## Phase 4: Verification

Run focused tests from `examples/react-crdt`:

```sh
npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts
```

If the focused suite passes and no unexpected type errors appear, no broader browser or collaboration test should be required because the behavior is local UI layout only and does not affect CRDT state, persisted positions, or lobby protocol.
