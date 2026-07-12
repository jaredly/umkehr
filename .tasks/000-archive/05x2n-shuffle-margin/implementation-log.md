# Implementation Log

## Phase 1

- Added `shufflePreviewMarginRatio` and `shufflePreviewMarginForStage(...)` in `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`.
- Extended `arrangeUnplacedPieces(...)` with an optional absolute `stageMargin` argument that defaults to `0`.
- Kept the existing exact-stage grid and perimeter-shelf algorithms unchanged behind a private `arrangeUnplacedPiecesForStage(...)` helper.
- Added translation after expanded-stage packing so the margin applies evenly around the original preview rectangle.
- Issue handled: invalid or non-finite original stage sizes still bypass margin expansion and preserve the previous empty-placement behavior.

## Phase 2

- Updated `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx` so `arrangeLocalUnplacedPieces(...)` computes `shufflePreviewMarginForStage(surfaceSize)` and passes it to `arrangeUnplacedPieces(...)`.
- This covers initial local layout, reshuffle, board-change regeneration, and missing local-position regeneration because all of those paths use `arrangeLocalUnplacedPieces(...)`.
- No direct changes were needed in `JigsawPanel.tsx` or `JigsawStrangersPlaying.tsx`.

## Phase 3

- Added focused tests in `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`.
- Covered shortest-side margin calculation, invalid dimensions, deterministic margin packing, grid packing clearance, and perimeter-shelf clearance.
- Left the existing four-argument `arrangeUnplacedPieces(...)` tests unchanged to preserve exact-stage packing coverage.

## Phase 4

- `npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts` passed in `examples/react-crdt`: 1 file, 144 tests.
- `npm exec tsc -- -p tsconfig.json --noEmit` exited 0 in `examples/react-crdt`.
- Issue noted: the TypeScript command printed `Error connecting to agent: Operation not permitted`, but still exited successfully and reported no TypeScript diagnostics.
- Working-tree note: there are unrelated modified files in the repo, including broader sub-board resize work in `JigsawBoard.tsx`, `src/style.css`, and jigsaw smoke/test files. I left those changes untouched.
