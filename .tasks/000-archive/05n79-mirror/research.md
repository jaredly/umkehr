# Research: Mobius Voronoi Mirror Mismatch

## Task

`src/jigsaw`: Mobius Voronoi generation should make the bottom half of the unwrapped board a mirror image of the top half, but the generated geometry is visibly off. The question was whether mirroring the original perturbed points should have been enough.

## Short Answer

Mirroring only the perturbed Voronoi sites is not enough for the current implementation.

For Mobius Voronoi boards, `generateVoronoiJigsawBoard` does mirror the site coordinates into the bottom half:

- Source top-half site: `(source.x, source.y)`
- Mirrored bottom-half site: `(imageSize.width - source.x, source.y + surfaceSize.height)`

That happens in `src/jigsaw/generate.ts` lines 219-228.

But after that, the code recomputes every Voronoi cell as an ordinary cell in the full double-height rectangle:

```ts
sites.map((site, index) => voronoiCell(site, index, sites, imageSize, concreteGrid))
```

That happens at lines 231-236.

This breaks exact mirror symmetry because the clipping domain and neighbor set seen by a top-half site are not the mirrored clipping domain and neighbor set seen by its paired bottom-half site.

## Why The Mirrored Sites Do Not Produce Mirrored Cells

The top half is solved in the same finite rectangle as the bottom half: `0 <= y <= imageSize.height`.

That rectangle is not symmetric under the intended Mobius pair transform:

```ts
mirrorTopToBottom(point) = {
    x: imageSize.width - point.x,
    y: point.y + surfaceSize.height,
}
```

A top boundary at `y = 0` maps to the middle seam at `y = surfaceSize.height`, not to another boundary. So a top-row cell can be clipped by the outer board edge while its bottom paired cell is clipped by neighboring Voronoi sites around the middle seam. Those are different constraints, so the cells diverge even when their centers are perfectly mirrored.

I checked the built generator for the existing seeded test case:

```ts
generateJigsawBoard(30, {
    type: 'voronoi',
    surface: 'mobius',
    seed: 'mobius-voronoi',
})
```

Piece `0` and its declared pair `35` have mirrored centers:

```txt
piece 0 center:  { x: 117.05593703314662, y: 20.85712156863883 }
piece 35 center: { x: 602.9440629668534,  y: 560.8571215686388 }
```

But their transformed polygon vertices do not match. A quick nearest-vertex comparison for the first top row showed large mismatches:

```txt
0 -> 35: max nearest transformed-vertex distance 87.753
1 -> 34: max nearest transformed-vertex distance 0.474
2 -> 33: max nearest transformed-vertex distance 19.380
3 -> 32: max nearest transformed-vertex distance 92.125
4 -> 31: max nearest transformed-vertex distance 66.321
5 -> 30: max nearest transformed-vertex distance 67.119
```

The small `1 -> 34` case appears incidental; the broader pattern confirms that paired centers do not imply paired cells.

## Secondary Source Of Asymmetry: Tabs

Even if the base Voronoi polygons were mirrored, tab generation can still break the visual pairing.

`tabSpecsForSharedEdges` creates a tab independently for each shared edge:

- Radius is derived from all edge-center distances.
- `outwardPiece` is chosen with the next random value.

Relevant code: `src/jigsaw/generate.ts` lines 814-840.

If the bottom-half shared edges are separate generated edges instead of transformed copies of the top-half edges, their radii and tab directions can diverge. For exact paired pieces, tab specs also need to be paired or generated from transformed top-half specs.

## Topology / Neighbor Question

There is also a possible Mobius topology issue separate from the mirror-image visual.

For rectangular Mobius boards, `mobiusPairs` maps top piece `(row, col)` to bottom piece `(row + rows, cols - 1 - col)`, which matches horizontal mirroring.

However, the vertical wrap edges currently connect bottom row column `col` to top row column `col` without a flip:

```ts
const top = col;
const bottom = (concreteGrid.rows - 1) * concreteGrid.cols + col;
```

And the current rectangular Mobius tests explicitly expect no `flip` on those loop neighbors.

For Voronoi Mobius boards, `sharedEdgesForVerticalPeriodicPolygons` also uses vertical periodic copies only. It shifts by `y` and does not apply an `x` reflection or a neighbor `flip`.

Open question: is `surface: 'mobius'` intended to model true Mobius boundary identification for neighbors, or only to expose a double-height source image where the lower half is a mirrored duplicate for rendering/content purposes?

If it is true Mobius topology, the wrap neighbor logic likely needs horizontal reversal/flip. If the immediate goal is only that bottom-half geometry visually mirrors top-half geometry, this can be addressed independently by constructing bottom pieces as transformed copies.

## Likely Fix Directions

There are two reasonable fix directions.

### Option A: Direct Transform Duplication

The most direct fix is to generate Voronoi geometry for the top half once, then derive the bottom half by transforming the top-half geometry.

Suggested shape:

1. Generate top-half sites and top-half Voronoi polygons in `surfaceSize`, similar to plane Voronoi generation.
2. Build bottom-half sites from the top-half sites using the existing mirror pairing:

   ```ts
   x' = imageSize.width - x
   y' = y + surfaceSize.height
   ```

3. Build bottom-half polygons by applying the same transform to the paired top-half polygons, not by running a second full-image Voronoi solve.
4. Derive centers from the transformed sites or transformed top centers.
5. Build shared edges so that paired edges remain paired. For tabs, either:
   - generate tabs before duplicating and transform the tabbed masks; or
   - generate tab specs for top-half edges and derive paired bottom-half specs from them.
6. Add tests that assert pair geometry exactly mirrors:
   - centers match the transform;
   - masks match after transforming global coordinates;
   - tabbed masks match after transforming global coordinates;
   - `mobiusPairs` remains reciprocal.

This approach avoids depending on global Voronoi symmetry that the finite clipping rectangle does not actually have.

### Option B: Solve On A Mobius Cover And Crop

Another viable approach is to solve Voronoi cells on a taller slice of the Mobius universal cover, then keep the middle exported board. This can preserve wrapping behavior without making the final board edges act like hard clipping boundaries.

The important detail is that this should be a Mobius cover, not just a plain 4x-height vertical repeat.

The Mobius transform is:

```ts
T(point) = {
    x: imageSize.width - point.x,
    y: point.y + surfaceSize.height,
}
```

Applying it twice returns to the original horizontal orientation one full exported image lower:

```ts
T(T(point)) = {
    x: point.x,
    y: point.y + 2 * surfaceSize.height,
}
```

So the cover should alternate orientation by each `surfaceSize.height` band:

```txt
... original, mirrored, original, mirrored, original, mirrored ...
```

A concrete implementation could:

1. Generate the base top-half sites in `0 <= y < surfaceSize.height`.
2. Create several vertical cover bands by repeatedly applying `T` and `T^-1`.
3. Run the Voronoi clipping against the cover sites in a 4x-height or larger working rectangle.
4. Keep the central 2x-height fundamental domain that corresponds to the exported unwrapped board.
5. Translate/crop retained polygons back into exported `0 <= y <= imageSize.height` coordinates.
6. Build neighbors from the cropped polygons, with boundary neighbors using the Mobius transform rather than plain vertical periodic shift.

This would make cells near the exported top and bottom edges see the matching wrapped context instead of a hard rectangle boundary. A 4x-height solve should usually provide one full band of context above and below the exported 2x-height board; a larger cover or a true periodic-nearby-copy implementation would be more robust.

This approach also clarifies why a plain 4x vertical periodic solve is not sufficient by itself: plain vertical periodicity gives cylinder behavior. Mobius behavior requires horizontal reflection each time a site crosses a `surfaceSize.height` band.

Tradeoff: this option is more general for true Mobius Voronoi topology, but it has more implementation details around cropping, polygon clipping at the exported window, and boundary neighbor/flip metadata.

## Open Questions

1. Should Mobius Voronoi pair symmetry be exact for every piece, including boundary pieces and tabs, or is approximate visual similarity acceptable?
    - exact
2. Should tests compare only the raw polygon masks, or should they compare final tabbed masks too?
    - final tabbed masks
3. Is `surface: 'mobius'` meant to have true Mobius neighbor topology with horizontal reversal at the wrap boundary?
    - so the horizontal reversal happens in the middle. the very bottom and top of the 2x-high image wrap without reversal
4. If true Mobius topology is expected, should existing rectangular Mobius tests be updated to expect reversed wrap columns and `flip: {x: true, y: false}`?
    - we're not using flips anymore I don't think
5. For the cover approach, is a 4x-height working solve enough, or should the implementation use a true nearby-copy periodic/Mobius clipping routine?
    - 4x ought to be enough
6. Should the top-half Voronoi cells themselves be periodic across the Mobius seam, or should the seam remain a normal boundary in the duplicated unwrapped representation?
    - I don't know what you mean
7. Are existing generated SVG fixtures such as `src/jigsaw/readme-mobius.svg` intended to be regenerated as part of the fix?
    - no I'll do that after
