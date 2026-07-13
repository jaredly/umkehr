# Implementation Log: Connected Component Outer Borders

## 2026-07-12

- Started implementation from `plan.md`.
- Found unrelated local edits already present for jigsaw sub-board doubletap/jump behavior in `JigsawBoard.tsx`, `jigsaw.ts`, `jigsaw.test.ts`, and `jigsaw-solo.spec.ts`; preserving those changes and layering this task around them.
- Phase 1/2 core work:
  - Added optional `edgeId` metadata to core jigsaw `PathSegment`s.
  - Tagged generated shared edges in masks, including tabbed cubic segments and surface/wrap edges.
  - Added `componentOuterBorderPaths(...)` to the public `src/jigsaw` API.
  - Added geometry fallback for legacy boards without edge IDs.
- Issue/workaround: initially split untabbed polygon sides to tag partial shared contacts, but that changed existing monotile mask side indexes and broke a generation test. Reworked untabbed masks to preserve their current segment structure and tag only full-side shared edges; complex legacy/partial cases rely on geometry matching.
- Issue/workaround: Mobius mirrored pieces initially inherited source-piece edge IDs. Added geometry-based copying from the target piece's pre-mirror mask so mirrored pieces keep their own neighbor edge IDs.
- Verification: `npm exec vitest -- run src/jigsaw/index.test.ts` passes.
- Phase 4/5 React integration:
  - Added `drawOnlyConnectedComponentOuterBorders = true` in `JigsawBoard.tsx`.
  - Wired `componentOuterBorderPaths(...)` into the piece renderer; clip paths and hit paths still use the full mask path.
  - Added `borderPath` through `JigsawPieceView` and its memo comparator.
  - Added a Playwright smoke test that clicks `Clue` and verifies visible border paths diverge from full hit paths after pieces connect.
- Issue/workaround: `typecheck:examples` initially failed because `componentOuterBorderPaths(...)` accepted full `JigsawBoard`, but `examples/react-crdt` uses `JigsawBoardArtifact` without `grid`. Narrowed the helper input type to `Pick<JigsawBoard, 'pieces'>`.
- Verification:
  - `npm exec vitest -- run src/jigsaw/index.test.ts` passes.
  - `npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts` passes from `examples/react-crdt`.
  - `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts` passes from `examples/react-crdt`.
  - `npm run typecheck` passes.
  - `npm run typecheck:examples` passes.
