# Plan: Fix Mobius Voronoi Mirror Geometry

## Goal

Make `generateJigsawBoard({type: 'voronoi', surface: 'mobius', tabs: true})` produce an unwrapped 2x-height board where the bottom half is an exact mirror image of the top half, including final tabbed masks.

The desired unwrapped Mobius representation is:

- Top half: original generated Voronoi geometry.
- Bottom half: horizontally mirrored copy of the top half.
- Middle seam: horizontal reversal happens here.
- Top/bottom boundary of the 2x-high exported image: wraps without horizontal reversal.
- Existing generated SVG fixtures should not be regenerated as part of this task.

## Phase 1: Add Symmetry Test Coverage

Add tests before changing the generator so the current failure is captured precisely.

1. Add a helper that converts a piece mask to global points:

   ```ts
   globalPoint = {
       x: piece.center.x + segmentPoint.x,
       y: piece.center.y + segmentPoint.y,
   }
   ```

   Include all final mask points that affect rendered geometry:

   - `Line.to`
   - `Quadratic.control`, `Quadratic.to`
   - `Cubic.control1`, `Cubic.control2`, `Cubic.to`

2. Add a helper that mirrors a top-half global point into the bottom half:

   ```ts
   {
       x: board.imageSize.width - point.x,
       y: point.y + board.surfaceSize.height,
   }
   ```

3. Add assertions for non-tabbed Mobius Voronoi boards:

   - `board.surface === 'mobius'`
   - `board.imageSize.height === board.surfaceSize.height * 2`
   - `mobiusPairs` is reciprocal
   - every top-half piece has a bottom-half pair
   - paired centers match the mirror transform exactly enough for floating point tolerance
   - paired final mask geometry matches the mirror transform

4. Add the same geometry assertions for tabbed Mobius Voronoi boards. This is the key acceptance test because final tabbed masks must mirror exactly.

5. Keep the existing finite-geometry, bounds, area, and reciprocal-neighbor checks.

Notes:

- Match masks by transformed global coordinates, not by local mask coordinates, because paired pieces have different centers.
- If mirrored polygon winding reverses point order, normalize comparison by allowing reversed cyclic order.
- Use a small epsilon such as `1e-6` or `1e-5`; the current geometry code already uses similar tolerances.

## Phase 2: Introduce Mobius Cover Helpers

Add small geometry helpers in `src/jigsaw/generate.ts` near the existing Voronoi helpers.

1. Add `mobiusTransform(point, imageWidth, surfaceHeight, bandOffset)` or equivalent.

   The transform should alternate orientation by each `surfaceSize.height` band:

   ```txt
   band -1: mirrored
   band  0: original
   band  1: mirrored
   band  2: original
   ```

   For a base top-half point `(x, y)`, band `k` maps to:

   ```ts
   {
       x: k % 2 === 0 ? x : imageWidth - x,
       y: y + k * surfaceHeight,
   }
   ```

2. Add helpers to transform whole polygons and centers.

3. Add a helper to translate/crop polygons from cover coordinates into exported coordinates.

   The exported board should keep the central 2x-height domain from the cover and translate it back to `0 <= y <= imageSize.height`.

4. Keep these helpers local to `generate.ts` unless another module already needs them.

## Phase 3: Build Mobius Voronoi From A 4x Cover

Replace the Mobius branch inside `generateVoronoiJigsawBoard`.

Current behavior:

- Generate top-half sites.
- Mirror sites into bottom half.
- Run `voronoiCell` against the final 2x-height rectangle.

New behavior:

1. Generate base top-half sites exactly as today, using `surfaceSize.width / grid.cols` and `surfaceSize.height / grid.rows`.

2. Build a 4x-height cover from those base sites.

   Suggested working bands:

   ```txt
   band -1: mirrored copy above
   band  0: original top half
   band  1: mirrored bottom half
   band  2: original copy below
   ```

   Solve in cover coordinates from `y = -surfaceSize.height` through `y = 3 * surfaceSize.height`.

3. Run Voronoi clipping for cover sites against the 4x cover rectangle.

   The retained exported pieces should come from bands `0` and `1`, not from the outer context bands.

4. Crop each retained polygon to the exported window:

   ```txt
   0 <= x <= imageSize.width
   0 <= y <= imageSize.height
   ```

   If the implementation solves in a shifted middle window instead, translate back to exported coordinates after cropping.

5. Preserve the existing piece ordering:

   - Top half remains row-major original order.
   - Bottom half remains row-major mirrored order compatible with `rectangularMobiusPairs(grid)`.

6. Use retained cover-site positions as centers for pieces, translated into exported coordinates.

7. Keep `imageSize`, `surfaceSize`, `grid`, `pieceCount`, `surface`, and `mobiusPairs` output shape unchanged.

Implementation note:

- This phase may need a generalized clipping helper such as `clipPolygonToRect`.
- Avoid changing plane or torus Voronoi generation paths.

## Phase 4: Rework Mobius Shared Edges And Neighbors

After the polygons are mirrored/cropped correctly, rebuild shared-edge detection for Mobius Voronoi.

1. Keep ordinary internal shared edges with `sharedEdgesForPolygons(polygons, concreteGrid)`.

2. Review the vertical boundary edge logic.

   The intended exported representation now says:

   - middle seam has horizontal reversal because bottom is a mirrored continuation of top;
   - top/bottom exported boundary wraps without reversal.

   Therefore the existing vertical periodic wrap may remain directionally correct for the top/bottom boundary, but it needs to be verified against the new cover-generated geometry.

3. Do not introduce `flip` metadata unless a failing neighbor test shows it is still required. The current direction is that flips are not part of the desired solution.

4. Keep reciprocal-neighbor tests passing.

5. If boundary shared-edge detection becomes fragile, derive boundary neighbors from cover adjacency instead of rediscovering them from cropped polygons.

## Phase 5: Preserve Exact Tabbed Mirror Symmetry

The tests require final tabbed masks to mirror, not just raw polygons.

1. Check whether the rectangular tab-generation fix already guarantees paired tab specs when polygons are mirrored.

2. If final tabbed masks still diverge for Mobius Voronoi, pair tab generation explicitly:

   - Generate tab specs for top-half shared edges.
   - Transform or reuse the paired spec for the mirrored bottom-half edge.
   - Ensure paired edges use mirrored radius, control points, and tab direction.

3. Keep random consumption deterministic for a given seed.

   If the implementation changes seed output for Mobius Voronoi, that is acceptable only if tests assert reproducibility rather than exact historical geometry.

## Phase 6: Verification

Run focused checks first:

```sh
npm exec vitest -- run src/jigsaw/index.test.ts
```

Then run broader validation if the focused tests pass:

```sh
npm run typecheck
npm test -- src/jigsaw/index.test.ts
```

Expected outcomes:

- Mobius Voronoi non-tabbed pair geometry mirrors exactly.
- Mobius Voronoi tabbed final masks mirror exactly.
- Existing plane, torus, rectangular, and rectangular Mobius tests still pass.
- No generated SVG fixture changes are included.

## Risks

1. Cropping Voronoi polygons from the cover may create tiny duplicate or near-zero edges. Reuse `dedupePolygon` and existing epsilon conventions.
2. A 4x cover should be enough, but extreme perturbations could still expose edge cases if a cell reaches beyond one context band. If this happens, expand to more cover bands or switch to a nearby-copy Mobius clipping routine.
3. Bounds may grow when tabs are mirrored near the seam or exported boundary. Keep `maskFitsBounds` coverage.
4. Neighbor discovery at the exported top/bottom boundary may need to use cover adjacency rather than geometric overlap after cropping.
