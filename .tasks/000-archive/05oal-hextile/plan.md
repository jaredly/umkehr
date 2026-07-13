# Plan: Hex Tile Jigsaw Type

## Decisions From Research

- Add a new generation type named `hex`.
- Expose hex boards in the React jigsaw create-document UI.
- Use regular full hexagons, not clipped boundary fragments.
- Keep every full hex that intersects the source image rectangle, including barely-intersecting edge pieces.
- Fill portions of pieces outside the source image with black.
- Persist the outside-image fill policy on board/artifact data so loaded boards render the same way.
- Support `tabs: true` for hex boards.
- Start with plane-only hex boards. Reject or prevent `surface: 'torus'` and `surface: 'mobius'` for `type: 'hex'`.
- Use seeded random offsets/crop alignment so boards with the same seed reproduce and boards with different seeds can vary.
- Piece count only needs to be approximate. A broad tolerance such as `0.75x` to `1.35x` requested is acceptable.

## Phase 1: Public Type And Validation

Update the core and app type surface so `hex` is accepted consistently.

Files:

- `src/jigsaw/types.ts`
- `src/jigsaw/generate.ts`
- `src/jigsaw/index.ts`
- `src/jigsaw/jigsaw-board-svg.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/model.ts`

Tasks:

1. Extend `JigsawGenerationType` to include `hex`.
2. Add `generateJigsawBoard()` dispatch for `options.type === 'hex'`.
3. Add a create-dialog option labeled `Hexagons` or `Hex tiles`.
4. Update app-level `isJigsawGenerationType()` to accept `hex`.
5. Add validation that hex boards are plane-only:
   - If `type` changes to `hex`, coerce the create-dialog surface to `plane` or disable non-plane options.
   - Reject `{type: 'hex', surface: 'torus'}` and `{type: 'hex', surface: 'mobius'}` in document init validation.
   - Throw in core generation for non-plane hex calls so programmatic misuse is visible.
6. Update CLI usage/title text to mention `type: "hex"`.
7. Update board title generation so hex boards are clearly named, for example `30 piece tabbed Hexagons hue puzzle`.

Acceptance checks:

- Existing rectangular, Voronoi, and other supported board types still validate and generate unchanged.
- `{pieceCount: 30, type: 'hex'}` validates and creates a plane board.
- Hex with torus or Mobius is rejected before board creation in the app and fails visibly in core generation.

## Phase 2: Core Hex Geometry

Implement full hex tiling in `src/jigsaw/generate.ts`, reusing the existing polygon-to-piece pipeline.

Files:

- `src/jigsaw/generate.ts`
- `src/jigsaw/types.ts`

Tasks:

1. Add `generateHexJigsawBoard(pieceCount, options)`.
2. Normalize `imageSize` with the existing helper. Treat the source image as the rectangle `(0, 0)` to `(width, height)`.
3. Use a flat-top regular hex layout:

```ts
const hexHeight = Math.sqrt(3) * side;
const colStep = 1.5 * side;
const rowStep = hexHeight;
const center = {
    x: col * colStep + offset.x,
    y: (row + (col % 2 === 0 ? 0 : 0.5)) * rowStep + offset.y,
};
```

4. Estimate initial side length from area:

```ts
const side = Math.sqrt((imageSize.width * imageSize.height / pieceCount) / (3 * Math.sqrt(3) / 2));
```

5. Use the existing seeded random source to choose a small lattice offset/crop alignment. Keep offsets bounded so the source rectangle remains covered.
6. Generate candidate hex centers over an expanded region around the image rectangle.
7. Build each full six-point hex polygon in global image coordinates.
8. Keep every hex polygon that intersects the image rectangle. Do not clip kept polygons.
9. Implement `polygonIntersectsRect()` for convex hexes and the image rectangle:
   - any polygon point inside rect,
   - any rect corner inside polygon,
   - any polygon edge intersects any rect edge.
10. Use `centerOfBounds(boundsForPolygon(hexPolygon))` for piece centers.
11. Use `piecesFromPolygons()` for masks, bounds, and optional tabs.
12. Set `board.pieceCount` to the actual number of kept hexes.
13. Set `surfaceSize` to the source image size and allow piece centers/bounds/masks to extend outside it.
14. Set a compatibility `grid`, likely a square-ish grid derived from actual piece count or the generated lattice dimensions. Geometry remains authoritative.
15. Retry side length a small bounded number of times if count is far outside the target tolerance:
   - too many pieces: increase `side`;
   - too few pieces: decrease `side`.

Acceptance checks:

- Generated pieces are full regular hexes before tabs.
- At least one boundary piece extends outside the source image for representative image sizes.
- The image rectangle is covered by generated hexes, with no holes.
- Actual count is reasonably close to the requested count without overfitting exact counts.

## Phase 3: Hex Neighbors And Tabs

Build correct adjacencies without relying on rectangular-grid neighbor scans.

Files:

- `src/jigsaw/generate.ts`

Tasks:

1. Track lattice coordinates for every kept hex.
2. Build a map from lattice key to final piece index.
3. For each kept hex, check the six expected neighbor lattice coordinates.
4. Use `sharedEdgeForPolygons(a, polygonA, b, polygonB)` to confirm and construct shared edges.
5. Avoid duplicate shared edges by only adding pairs where `a < b`.
6. Build neighbors with `neighborsFromSharedEdges(sharedEdges, centers, imageSize, 'plane')`.
7. Pass `sharedEdges` into `piecesFromPolygons()` so `tabs: true` can reuse existing tab generation.
8. Verify tab sizing is reasonable for hex boards. If the existing `grid`-based tab sizing produces tabs that are too large or too small, add a nominal cell-size input or tune the synthetic grid for hex.
9. Ensure only shared internal edges receive tabs. Exterior boundary edges should remain plain unless there is an adjacent hex.

Acceptance checks:

- Interior hexes have six neighbors.
- Edge hexes have fewer neighbors where adjacent hexes are outside the kept set.
- Neighbor entries are reciprocal and offsets match center deltas.
- `tabs: true` produces curved internal shared edges while preserving finite masks and bounds.

## Phase 4: Black Outside-Image Fill

Make full boundary pieces render black outside the source image instead of wrapping source pixels.

Files:

- `src/jigsaw/types.ts`
- `src/jigsaw/generate.ts`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`

Tasks:

1. Persist a board-level fill policy. Reuse `backgroundColor?: string` if already present, otherwise add it to `JigsawBoard` and `JigsawBoardArtifact`.
2. Set hex boards to `backgroundColor: '#000000'`.
3. Preserve artifact compatibility:
   - existing boards can omit `backgroundColor`;
   - artifact normalization should accept and preserve a valid color string.
4. Pass `board.backgroundColor` into each piece canvas render.
5. In `PieceCanvas`, after clipping to the piece mask, fill the piece-local canvas with `backgroundColor` when present.
6. For boards with `backgroundColor`, draw only the overlapping source image rectangle without wrapping.
7. Keep existing wrapped drawing for torus/Mobius and for boards without a background fill.
8. Avoid drawing with negative or out-of-range source rectangles. Add a helper such as:

```ts
function drawImageRegion(
    context: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    sourceX: number,
    sourceY: number,
    width: number,
    height: number,
): void {
    // intersect requested source rect with 0..source.width/source.height,
    // offset destination by the clipped amount,
    // then drawImage only for the valid overlap.
}
```

Acceptance checks:

- Boundary hexes show black outside the image, not repeated/wrapped image pixels.
- Interior pieces render exactly as before.
- Rectangular and Voronoi plane boards still use wrapped sampling only if that is their existing behavior.
- Torus and Mobius rendering remains unchanged.
- Loaded hex board artifacts preserve black outside-image fill.

## Phase 5: SVG And Developer Tooling

Keep generated outlines inspectable and CLI-friendly.

Files:

- `src/jigsaw/svg.ts`
- `src/jigsaw/jigsaw-board-svg.ts`
- `src/jigsaw/README.md`
- `examples/react-crdt/scripts/jigsaw-pack-benchmark.ts`

Tasks:

1. Update SVG title generation for hex boards.
2. Ensure SVG serialization can show full boundary hex outlines that extend outside `0..imageSize`.
   - Prefer expanding the viewBox to include the union of global piece bounds.
   - If changing the default viewBox is too broad, add a serializer option and use it in samples/tests.
3. Update CLI usage examples to include `type: "hex"`.
4. Update README examples if desired.
5. Decide whether `jigsaw-pack-benchmark.ts` should include `hex`.
   - Include it if benchmark coverage should reflect every public board type.
   - Skip intentionally if the benchmark is only for current rectangular/Voronoi packing comparisons.

Acceptance checks:

- `jigsaw-board-svg '{"pieceCount":30,"type":"hex"}'` produces visible full hex outlines.
- Full boundary hexes are not cropped out of the SVG inspection output.

## Phase 6: Core Tests

Add focused tests for geometry, count, adjacency, tabs, determinism, and fill metadata.

Files:

- `src/jigsaw/index.test.ts`

Tests:

1. `generateJigsawBoard(30, {type: 'hex', seed: 'hex'})` returns finite geometry.
2. `board.backgroundColor` is `'#000000'`.
3. `board.pieceCount === board.pieces.length`.
4. Actual piece count is within broad tolerance, such as `0.75x` to `1.35x`, for representative requested counts.
5. Non-tabbed full hex masks have six points for at least interior pieces.
6. Masks fit their bounds.
7. At least one boundary piece has a global mask point outside the image rectangle.
8. The generated hexes cover the source image rectangle. Use a practical sampled-grid test inside the image rectangle.
9. Neighbor entries are reciprocal.
10. At least one interior piece has six neighbors.
11. Same seed produces identical boards.
12. Different seed changes board geometry or lattice alignment.
13. `tabs: true` produces curved segments and finite bounds.
14. `type: 'hex'` with `surface: 'torus'` or `surface: 'mobius'` throws.
15. SVG serialization includes all pieces and can show full boundary outlines.

## Phase 7: App Tests

Cover create-dialog validation, artifacts, rendering fill behavior, and interaction smoke tests.

Files:

- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- Possibly a component/canvas test file if rendering tests are split out.

Tests:

1. Document init validates `{pieceCount: 30, type: 'hex'}`.
2. Document init rejects hex with torus or Mobius.
3. `initialJigsawArtifacts(30, {type: 'hex'})` creates a board artifact with:
   - approximately requested count,
   - hex title,
   - `backgroundColor: '#000000'`.
4. Artifact load/normalize preserves `backgroundColor`.
5. A targeted canvas helper test verifies non-wrapping image drawing:
   - create a tiny source with distinctive edge colors;
   - request a region partly outside the source;
   - assert outside pixels are black and inside pixels match the source.
6. Packing/snap smoke tests include hex if public board types are enumerated.
7. Tabbed hex artifact creation creates valid masks and remains packable.

## Phase 8: Visual Verification

Run automated checks first, then verify the app in a browser.

Commands:

1. Run core jigsaw tests, for example:

```sh
npm exec vitest -- run src/jigsaw/index.test.ts
```

2. Run app jigsaw tests, for example:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
```

3. Start the example app:

```sh
npm run dev
```

Manual checks:

1. Create a hex jigsaw with stock image.
2. Confirm edge pieces are full hexes, not clipped.
3. Confirm portions outside the board image are black, not wrapped image content.
4. Create a tabbed hex jigsaw and confirm internal edges receive tabs.
5. Drag and snap several interior and boundary pieces.
6. Reshuffle and verify pieces remain visible and reasonably distributed.
7. Save/reload or otherwise reload artifact state and confirm black outside-image fill persists.

## Suggested Implementation Order

1. Add `hex` to type guards, UI, validation, and core dispatch.
2. Implement full hex polygon generation with seeded offset and intersection filtering.
3. Add hex lattice neighbor detection.
4. Wire tabs through existing `piecesFromPolygons()`.
5. Persist `backgroundColor: '#000000'` for hex boards.
6. Update piece rendering to fill black and draw non-wrapped source overlap.
7. Add core tests for geometry, determinism, tabs, and plane-only behavior.
8. Add app/artifact/rendering tests.
9. Update SVG/CLI docs and verify visually in the app.
