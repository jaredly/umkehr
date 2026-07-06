# Plan: Hat Aperiodic Monotile Jigsaw Type

## Decisions From Research

- Add a new generation type named `hat` with UI label `Hat monotile`.
- Generate valid hat tiling patches from substitution geometry, then randomize crop/transform.
- Return an approximate piece count. Start with an acceptable range of `0.65x` to `1.5x` the requested count.
- Respect existing seeded randomness: same seed should reproduce the same board; no seed may use `Math.random`.
- Support `tabs: true` for hat boards.
- Restrict hat boards to plane surfaces in both UI and validation.
- Do not clip edge pieces to the image rectangle. Include full hat tiles that intersect the image, and render the portions outside the image with a background fill, probably black.
- Put hat-specific geometry/substitution code in `src/jigsaw/hat.ts`.

## Phase 1: Public Type And App Integration

Update the type surface so `hat` is accepted anywhere a board generation type is already accepted.

Files:

- `src/jigsaw/types.ts`
- `src/jigsaw/generate.ts`
- `src/jigsaw/index.ts`
- `src/jigsaw/jigsaw-board-svg.ts`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw/model.ts`

Tasks:

1. Extend `JigsawGenerationType` to:

```ts
export type JigsawGenerationType = 'rectangular' | 'voronoi' | 'hat';
```

2. Update `generateJigsawBoard()` dispatch to call `generateHatJigsawBoard()` when `options.type === 'hat'`.
3. Add `Hat monotile` to the create-document board type selector.
4. Update `isJigsawGenerationType()` in the app to accept `hat`.
5. Update board title generation so hat boards are named clearly, e.g. `30 piece tabbed Hat monotile hue puzzle`.
6. Update CLI usage text to mention `type: "hat"`.
7. Add a concrete background-fill field if needed by rendering, for example `backgroundColor?: string` on `JigsawBoard` / `JigsawBoardArtifact`. Hat boards should set it to black by default, e.g. `#000000`; existing boards can omit it.
8. Enforce plane-only hat boards:
   - In the UI, disable or hide `torus` and `mobius` when board type is `hat`, or reset surface to `plane` when `hat` is selected.
   - In validation, reject `{type: 'hat', surface: 'torus'}` and `{type: 'hat', surface: 'mobius'}` with a clear message.
   - In core generation, either coerce hat boards to plane or throw for non-plane surfaces. Prefer throwing in core generation so invalid programmatic calls fail visibly.

Acceptance checks:

- Existing rectangular and Voronoi creation still works.
- `{pieceCount: 30, type: 'hat', surface: 'plane'}` validates.
- Hat with torus or Mobius is rejected before board creation in the app.

## Phase 2: Hat Geometry Module

Create `src/jigsaw/hat.ts` for the hat-specific math and patch generation. Keep it independent of app artifacts and only return geometry useful to `generate.ts`.

Files:

- `src/jigsaw/hat.ts`
- `src/jigsaw/generate.ts`

Tasks:

1. Port the compact affine geometry helpers from `hatviz`:
   - point creation,
   - affine matrix multiply/inverse,
   - point transform,
   - translation/rotation,
   - segment matching.
2. Add the base hat outline from `hatviz` using the `hexPt()` coordinates from `research.md`.
3. Port the initial H/T/P/F metatile setup and substitution patch construction.
4. Expose a small API from `hat.ts`, for example:

```ts
export type HatPatchTile = {
    polygon: Coord[];
};

export function buildHatPatch(options: {
    minWidth: number;
    minHeight: number;
    random: () => number;
}): HatPatchTile[];
```

5. Make patch generation deterministic for a given `random` source.
6. Keep generated polygons consistently wound. If transforms introduce mixed winding, normalize before returning.

Acceptance checks:

- `buildHatPatch()` can produce a patch whose bounds exceed requested dimensions.
- Returned polygons use the same `Coord` shape as the rest of `src/jigsaw`.
- No app-specific types leak into `hat.ts`.

## Phase 3: Full Boundary Pieces, Fill, And Count Heuristics

Implement the hat board generator in `generate.ts`.

Files:

- `src/jigsaw/generate.ts`
- `src/jigsaw/hat.ts`

Tasks:

1. Add `generateHatJigsawBoard(pieceCount, options)`.
2. Normalize `imageSize` with the existing helper. Treat `imageSize` as the source image rectangle from `(0, 0)` to `(width, height)`.
3. Compute initial scale from area:

```ts
const targetTileArea = imageSize.width * imageSize.height / pieceCount;
const scale = Math.sqrt(targetTileArea / (8 * Math.sqrt(3)));
```

4. Build a patch large enough to cover the image after random crop/rotation.
5. Apply seed-driven randomization:
   - 60-degree rotation,
   - optional reflection,
   - crop offset within the oversized patch.
6. Keep full transformed hat polygons whose area overlaps the image rectangle.
7. Do not clip kept polygons. A boundary piece should keep its complete hat outline even if part of it lies outside the image rectangle.
8. Optionally drop tiles whose overlap with the image rectangle is only a negligible sliver. Use an overlap-area threshold relative to target tile area, such as `targetTileArea * 0.01`, then tune if samples include mostly black pieces.
9. Retry a bounded number of times if the count falls outside `0.65x` to `1.5x` requested:
   - if too many pieces, increase scale,
   - if too few pieces, decrease scale or request one more substitution level.
10. Set `board.pieceCount` to the actual kept tile count.
11. Set `surfaceSize` to the source image size for plane behavior, but allow piece centers and bounds to extend outside the source image rectangle.
12. Set `grid` to a synthetic best-effort grid for compatibility, for example `gridForPieceCount(requestedCount)` or a square-ish grid derived from actual count. The concrete pieces remain authoritative.

Acceptance checks:

- `generateJigsawBoard(30, {type: 'hat', seed: 'hat'})` returns a valid board.
- Actual piece count is generally within `0.65x` to `1.5x`.
- Some boundary-piece global mask points may lie outside the image rectangle.
- Every kept piece has meaningful image overlap or is intentionally accepted by the overlap threshold.
- The union of tile/image intersections covers the image rectangle without visible holes.

## Phase 3.5: Renderer And SVG Outside-Image Fill

Full boundary pieces require rendering outside the image source rectangle.

Files:

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `src/jigsaw/svg.ts`

Tasks:

1. Pass `board.backgroundColor` or an equivalent fill value into `PieceCanvas`.
2. In `PieceCanvas`, after clipping to the piece mask and before drawing the image, fill the whole piece-local canvas with that background color when present.
3. Draw the source image only for the intersection with the image rectangle on plane boards. Avoid relying on `drawImage()` with negative or out-of-range source coordinates.
4. Keep torus and Mobius wrapped image drawing unchanged.
5. Update SVG serialization so hat outlines are visible even when full pieces extend beyond `0..imageSize`. Prefer a viewBox based on the union of global piece bounds, or add a serializer option if changing default output is too broad.
6. If SVG fill support is useful for inspection, allow a background fill for pieces outside the image. The core requirement is interactive piece rendering.

Acceptance checks:

- Boundary pieces show image content inside the source image rectangle and black fill outside it.
- Existing rectangular, Voronoi, torus, and Mobius rendering remains unchanged.
- Hat SVG samples show full boundary piece outlines instead of clipping them to the image viewBox.

## Phase 4: Shared Edges And Tabs

Make hat pieces connect and optionally receive jigsaw tabs.

Files:

- `src/jigsaw/generate.ts`

Tasks:

1. Add an arbitrary polygon shared-edge detector, for example `sharedEdgesForAllPolygons(polygons)`.
2. Use polygon bounds to skip pairs that cannot touch.
3. Reuse `sharedEdgeForPolygons()` for segment overlap detection.
4. Build neighbors with `neighborsFromSharedEdges(sharedEdges, centers, imageSize, 'plane')`.
5. Reuse `piecesFromPolygons()` for both tabbed and non-tabbed hat pieces.
6. Adjust tab sizing if needed:
   - Existing `tabSpecsForSharedEdges()` uses `imageSize / grid` for radius limits.
   - For hat boards, pass a synthetic grid that gives a reasonable `cellSize`, or refactor tab sizing to accept an explicit nominal cell size.
   - Ensure boundary edges do not get tabs because only shared edges have tab specs.
7. Verify tabbed masks still fit bounds and reciprocal tabs interlock visually.

Acceptance checks:

- Neighbor entries are reciprocal.
- Neighbor offsets match center deltas.
- `generateJigsawBoard(30, {type: 'hat', tabs: true, seed: 'hat-tabs'})` includes curved mask segments.
- Tabbed hat pieces still have finite bounds and renderable masks.

## Phase 5: Tests

Add focused tests in both the core package and the example app.

Files:

- `src/jigsaw/index.test.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`

Core tests:

1. Hat generation returns finite geometry for a fixed seed.
2. Actual count equals `pieces.length` and is within broad tolerance.
3. Masks have at least 3 drawable points.
4. Bounds contain masks.
5. At least one boundary-piece global mask point can lie outside image bounds for a representative seed.
6. The union of full tile polygons intersected with the image rectangle covers the source image area.
7. Neighbors are reciprocal.
8. Same seed reproduces the same board.
9. Different seed changes the output.
10. Tabbed hat generation creates curved segments and valid bounds.
11. Non-plane hat generation fails or is explicitly rejected, matching the chosen core behavior.
12. SVG serialization includes all generated pieces and uses a viewBox that can show full boundary hats.
13. Hat boards carry or otherwise imply the black outside-image background fill.

App tests:

1. Document init validates `{pieceCount: 30, type: 'hat'}`.
2. Document init rejects hat with `surface: 'torus'` and `surface: 'mobius'`.
3. `initialJigsawArtifacts(30, {type: 'hat'})` returns a concrete board artifact with a hat title.
4. `initialJigsawArtifacts(30, {type: 'hat', tabs: true})` returns a board with at least one curved segment.
5. Existing rectangular, Voronoi, torus, Mobius, image, and tabs tests still pass.

Commands:

```sh
npm exec vitest -- run src/jigsaw/index.test.ts
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
```

## Phase 6: Visual Inspection And Tuning

Generate sample SVGs and inspect them before calling the feature done.

Files:

- `src/jigsaw/readme-hat.svg` or a temporary file under `/tmp`
- `src/jigsaw/README.md` if a permanent sample is desired

Tasks:

1. Generate a non-tabbed sample:

```sh
bun src/jigsaw/jigsaw-board-svg.ts '{"pieceCount":30,"type":"hat","seed":"hat-readme","strokeWidth":1.5}' /tmp/hat.svg
```

2. Generate a tabbed sample:

```sh
bun src/jigsaw/jigsaw-board-svg.ts '{"pieceCount":30,"type":"hat","tabs":true,"seed":"hat-tabs","strokeWidth":1.5}' /tmp/hat-tabs.svg
```

3. Inspect for:
   - full image coverage,
   - no obvious overlaps or holes,
   - no mostly black pieces caused by negligible image overlap,
   - recognizable hat geometry,
   - reasonable tab size,
   - full boundary hats with black outside-image regions.
4. Tune:
   - count tolerance retry logic,
   - minimum image-overlap threshold,
   - tab nominal cell size,
   - crop overscan.

Acceptance checks:

- Sample SVGs look usable at `9`, `30`, and `120` requested pieces.
- `600` and `1000` requested pieces complete in acceptable time for artifact generation.

## Notes And Risks

- The exact count cannot be guaranteed without distorting the geometry or doing heavy search. The implementation should prioritize valid coverage and playable piece shapes.
- Arbitrary shared-edge detection can become expensive at `1000` pieces. Start with bounding-box pruning; add spatial bucketing only if tests or benchmarks show it is needed.
- Tabs on short edges may be skipped by the existing minimum-radius logic. That is acceptable; not every internal edge needs a tab.
- Because boundary pieces remain full-size, masks and bounds may extend outside `imageSize`. Code that assumes global piece geometry stays inside the image rectangle needs to be updated or tested.
- Dropping tiles with tiny image overlap can leave tiny uncovered boundary areas. Keep any threshold conservative and verify image coverage in tests.
- Plane-only restriction should be enforced consistently. It is better to fail clearly than generate a board whose surface metadata says torus or Mobius but whose geometry is planar.
