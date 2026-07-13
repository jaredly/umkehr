# Research: Hex Tile Jigsaw Type

## Goal

Add a `src/jigsaw` generation type that cuts the board into regular hexagon tiles. It should behave like the existing rectangular pieces in the sense that the image area is covered by a regular tiling, but boundary hexes should remain full hexagons rather than being clipped to the board rectangle. The portion of any full edge piece that falls outside the source image should be filled with black. The actual piece count may approximate the requested preset count.

## Current State

Relevant files:

- `src/jigsaw/types.ts`
- `src/jigsaw/generate.ts`
- `src/jigsaw/index.ts`
- `src/jigsaw/svg.ts`
- `src/jigsaw/index.test.ts`
- `src/jigsaw/jigsaw-board-svg.ts`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw/model.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- `examples/react-crdt/scripts/jigsaw-pack-benchmark.ts`

The reusable model is already shape-agnostic:

```ts
export type JigsawPiece = {
    center: Coord;
    bounds: PieceBounds;
    mask: PathSegment[];
    neighbors: JigsawNeighbor[];
};
```

`generateJigsawBoard()` currently dispatches by `options.type`:

```ts
export type JigsawGenerationType = 'rectangular' | 'voronoi';
```

Rectangular and Voronoi generation both eventually produce:

- global polygons,
- centers,
- shared edges,
- neighbor offsets,
- local masks,
- local bounds.

That means a hex tiling can reuse the existing `piecesFromPolygons()` path once it has generated full hex polygons and neighbor edges.

The useful private helpers in `src/jigsaw/generate.ts` are:

- `normalizedGenerationImageSize()`
- `surfaceForOptions()`
- `sourceImageSizeForSurface()`
- `mobiusOrientationForOptions()`
- `boundsForPolygon()`
- `centerOfBounds()`
- `piecesFromPolygons()`
- `sharedEdgeForPolygons()`
- `neighborsFromSharedEdges()`
- `PieceCanvas` in `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx` currently calls `drawWrappedImageRegion()` for plane boards, which wraps source-image sampling outside the image bounds. Full edge hexes need different sampling behavior so out-of-image portions render black instead of wrapped image pixels.

## Recommended API

Add a third generation type:

```ts
export type JigsawGenerationType = 'rectangular' | 'voronoi' | 'hex';
```

Use UI label `Hexagons` or `Hex tiles`. `hex` is short and clear for JSON/API callers:

```ts
generateJigsawBoard(30, {type: 'hex'});
```

Dispatch before the rectangular fallback:

```ts
if (input.options.type === 'hex') {
    return generateHexJigsawBoard(input.pieceCount, input.options);
}
if (input.options.type === 'voronoi') {
    return generateVoronoiJigsawBoard(input.pieceCount, input.grid, input.options);
}
return generateRectangularJigsawBoard(input.pieceCount, input.grid, input.options);
```

`board.pieceCount` should be the generated `pieces.length`, not the requested preset count. This is already true for Mobius boards and matches the task's approximate-count requirement.

## Geometry

Use a regular flat-top hexagon layout. This gives each full tile horizontal top/bottom edges and staggered columns:

```ts
const hexHeight = Math.sqrt(3) * side;
const colStep = 1.5 * side;
const rowStep = hexHeight;
const center = {
    x: col * colStep,
    y: (row + (col % 2 === 0 ? 0 : 0.5)) * rowStep,
};
```

Flat-top hex vertices around a center are:

```ts
[
    {x: center.x + side, y: center.y},
    {x: center.x + side / 2, y: center.y + (Math.sqrt(3) / 2) * side},
    {x: center.x - side / 2, y: center.y + (Math.sqrt(3) / 2) * side},
    {x: center.x - side, y: center.y},
    {x: center.x - side / 2, y: center.y - (Math.sqrt(3) / 2) * side},
    {x: center.x + side / 2, y: center.y - (Math.sqrt(3) / 2) * side},
]
```

Full hex area is:

```ts
const hexArea = (3 * Math.sqrt(3) / 2) * side * side;
```

A good first scale estimate is:

```ts
const side = Math.sqrt((imageSize.width * imageSize.height / desiredPieceCount) / (3 * Math.sqrt(3) / 2));
```

Because full edge pieces extend past the image rectangle, the area estimate may slightly undercount or overcount depending on lattice alignment. That is acceptable, but a small bounded adjustment loop can keep counts from drifting too far:

1. Estimate `side` from area.
2. Generate all full hexes that intersect the image rectangle.
3. If actual count is outside a broad range, for example `< 0.75x` or `> 1.35x` requested, adjust by `side *= Math.sqrt(actual / desired)` and retry two or three times.

The count should not be optimized too aggressively; the task explicitly allows approximation.

## Boundary Strategy

Generate hex centers over an expanded bounding box:

- start at roughly `-2 * side` on both axes,
- end at `imageSize.width + 2 * side` and `imageSize.height + 2 * hexHeight`,
- use enough rows and columns to cover the rectangle despite staggered offsets.

For each full hex polygon:

1. Keep the original six-point hex polygon.
2. Include it if it intersects the image rectangle `[0, width] x [0, height]`.
3. Drop only polygons that have no intersection with the image rectangle.
4. Use `centerOfBounds(boundsForPolygon(hexPolygon))` for the piece center.

This produces full interior hexes and full edge/corner hexes. Boundary piece masks may extend beyond `0..imageSize.width` and `0..imageSize.height`; that is intentional under the new guidance.

The implementation still needs an intersection test between a convex hex and the image rectangle. This can be simpler than full polygon clipping:

```ts
function polygonIntersectsRect(
    polygon: Coord[],
    rect: {left: number; top: number; right: number; bottom: number},
): boolean {
    // true if any polygon point is inside the rect,
    // any rect corner is inside the polygon,
    // or any polygon edge intersects any rect edge.
}
```

For count tuning only, it may still be useful to compute intersection area, but it is not required for the first implementation.

## Image Fill Strategy

Full edge pieces create source samples outside the image rectangle. The desired behavior is black fill for those areas.

The React app currently draws plane pieces through `PieceCanvas` with:

```ts
drawWrappedImageRegion(context, source, sourceX, sourceY, bounds.width, bounds.height, sourceBand);
```

That function wraps coordinates with `positiveModulo()`, which is correct for torus-like visual wrapping but wrong for full hex edge pieces. A full edge hex would otherwise show repeated image pixels where it should show black.

Recommended approach:

- Add board metadata that says how out-of-image source samples should be filled, for example `backgroundColor?: string` or `outsideImageFill?: 'wrap' | 'black'`.
- For `type: 'hex'`, set that metadata to black.
- In `PieceCanvas`, after applying the piece mask as the canvas clip, fill the piece area with black when the board requests black outside-image fill.
- Draw only the overlapping source-image rectangle without wrapping for that mode.

The core board artifact currently stores concrete geometry but not the generation type. If rendering behavior depends on full edge pieces, the fill policy should be stored on the board/artifact rather than inferred from `options.type` at creation time. Otherwise loaded hex boards would lose the black-fill behavior.

## Neighbor Detection

The current `sharedEdgesForPolygons(polygons, grid)` uses `nearbyGridIndexes()` on a rectangular grid. A raw hex lattice can be stored row-major, but filtering offscreen cells makes that rectangular index assumption fragile.

Recommended approach for hex:

- Keep lattice coordinates for every generated hex.
- After dropping hexes that do not intersect the image rectangle, retain a map from lattice key to final piece index.
- For each kept cell, check only the six known hex neighbor coordinates.
- For each candidate pair, call the existing `sharedEdgeForPolygons(a, polygonA, b, polygonB)`.
- Add the returned edge if present and avoid duplicates with `a < b`.

This is more efficient and more exact than all-pairs detection, and it does not require changing the existing rectangular/Voronoi path.

For odd-column flat-top layout, likely neighbor offsets are:

```ts
const same = [
    {dc: -1, dr: 0},
    {dc: 1, dr: 0},
    {dc: 0, dr: -1},
    {dc: 0, dr: 1},
];
const oddColumnDiagonals = [
    {dc: -1, dr: 1},
    {dc: 1, dr: 1},
];
const evenColumnDiagonals = [
    {dc: -1, dr: -1},
    {dc: 1, dr: -1},
];
```

Verify these with tests rather than trusting the formula blindly; off-by-one parity bugs are easy in hex grids.

## Tabs

The requested type is "hexagons", so the default should be clean straight hex edges. Existing `tabs: true` can technically work because `piecesFromPolygons()` can add tab curves to arbitrary shared polygon edges.

Recommended behavior:

- `type: 'hex'` and `tabs !== true`: straight regular full hexes.
- `type: 'hex'` and `tabs === true`: allow jigsaw tabs on internal hex edges, because this matches existing rectangular behavior and reuses the shared tab implementation.

One caveat: tabbed boundary-adjacent hex pieces can extend even farther outside the image rectangle. Existing bounds are recomputed from masks, so this should render, but tests should assert bounds fit masks and generated masks remain finite. If preserving the exact hex silhouette is more important than tab support, disable tabs for `hex`.

## Surfaces

Plane support is straightforward and should be the first implementation.

Torus support is possible for regular hexes, but it requires periodic hex generation and wrap edges. It is not implied by the task. Mobius support is more complex because the unwrapped double image plus mirrored pairing must preserve exact paired masks.

Recommended first behavior:

- Support `type: 'hex'` on `surface: 'plane'`.
- Treat non-plane surfaces as an open question before implementation.

If implementation must be forgiving, force `surface` to plane for `hex`. If implementation should be explicit, reject `surface: 'torus' | 'mobius'` in the app validation and document that core generation currently ignores or rejects those combinations.

## App Integration

If the user-facing React jigsaw app should expose this type, update:

- `src/jigsaw/types.ts`: add `'hex'`.
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`: add a board type option labeled `Hexagons` or `Hex tiles`.
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`: update `isJigsawGenerationType()` to accept `'hex'`.
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`: update title generation so hex boards do not appear as generic hue puzzles with no shape label.
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`: persist the black outside-image fill policy in board artifact data if the rendering layer needs it after reload.
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`: update piece canvas image sampling so hex boundary pieces use black outside the image instead of wrapped pixels.
- `src/jigsaw/jigsaw-board-svg.ts`: mention `type: "hex"` in usage and title generation.
- `examples/react-crdt/scripts/jigsaw-pack-benchmark.ts`: include or intentionally skip `hex` in the type loop.

The artifact format stores concrete generated board geometry, so old boards should remain loadable without an artifact version bump unless validation currently assumes only rectangular/Voronoi type strings in stored data. From the inspected artifact code, stored board data does not include the generation type.

## Tests To Add

Core tests in `src/jigsaw/index.test.ts`:

- `generateJigsawBoard(30, {type: 'hex'})` returns finite geometry.
- `board.pieceCount === board.pieces.length`.
- `board.pieceCount` is within a broad tolerance of the requested count.
- Each mask has at least 3 points.
- Each mask fits its `bounds`.
- Interior masks have six vertices and edge masks are still full hexes.
- At least one edge/corner piece extends outside the image rectangle for common image sizes.
- The union of generated full hexes covers the image rectangle. A practical test can sample a grid of points inside the image and assert each point is inside at least one generated hex.
- Neighbor entries are reciprocal.
- An interior piece has six neighbors.
- Rendering tests or targeted canvas tests verify out-of-image regions draw black rather than wrapped source pixels.
- Seeded generation is stable if the implementation uses random crop/offset. If no randomness is used for hex, document that `seed` has no effect.

App tests in `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`:

- document init validates `{pieceCount: 30, type: 'hex'}`.
- `initialJigsawArtifacts(30, {type: 'hex'})` creates a board artifact with approximately the requested piece count.
- packing/snap smoke tests include `hex` if the board is exposed in the app.

## Open Questions

1. Should the public type string be `hex`, `hexagon`, or `hexagonal`? Recommendation: `hex`.
    - hex
2. Should the app expose this immediately, or is the task only for the core `src/jigsaw` library?
    - yes
3. Should `tabs: true` add jigsaw tabs to hex tile edges, or should hex boards always remain clean straight-edged tiles?
    - yes tabs
4. What should happen for `surface: 'torus'` and `surface: 'mobius'` with `type: 'hex'`? Recommendation: start with plane-only behavior.
    - yeah start with plane-only
5. Should the hex lattice be deterministic and aligned the same way every time, or should `seed` choose a small crop offset/parity so boards of the same count can vary?
    - yeah let's offset
6. How approximate is acceptable for the count? A broad tolerance such as 75% to 135% is easy; tighter matching needs a small scale-adjustment loop.
    - sure
7. Should barely-intersecting full edge hexes be kept whenever they touch the image, or should there be a minimum intersection area? Keeping every intersecting full hex guarantees coverage but can create pieces with only a tiny amount of image content.
    - yes, the outside should be black
8. Where should the black outside-image fill policy live? Recommendation: store it in board/artifact data so loaded hex boards render consistently.
    - sounds good

## Suggested Implementation Order

1. Add `'hex'` to `JigsawGenerationType`.
2. Implement hex polygon generation and image-rectangle intersection filtering in `src/jigsaw/generate.ts`.
3. Implement hex-specific neighbor detection from lattice coordinates.
4. Reuse `piecesFromPolygons()` for masks, bounds, tabs, and neighbors.
5. Add/persist a board fill policy for black outside-image pixels.
6. Update the React piece renderer to draw black outside the source image for that policy.
7. Add core geometry and rendering/fill tests.
8. Update CLI docs/title generation.
9. Update React app type guard, selector, artifact title, and app tests if the type should be user-facing.
