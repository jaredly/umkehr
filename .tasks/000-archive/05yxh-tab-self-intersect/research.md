# Research: tab self-intersections

## Summary

The tabbed jigsaw path is built in `src/jigsaw/generate.ts`:

- `piecesFromPolygons` assigns tab specs once per shared edge, then calls `tabbedPolygonToMask` for each piece.
- `tabSpecsForSharedEdges` chooses a tab `radius` from the shared-edge length and nearby tab-center spacing.
- `pushTabSegments` turns each tabbed shared edge into six cubic Bezier segments using fixed ratios of `tab.radius`.

The current spacing logic reduces tab radius when other tab centers are nearby, but it does not check the final Bezier path for self-intersection and it does not account for the angle between adjacent sides of the same polygon. Acute vertices can therefore still produce crossing side curves.

## Concrete Repro

I reproduced a sampled self-intersection with the current generator using an interior acute triangle:

```ts
generateJigsawBoard({
    type: 'voronoi',
    fundamentalShape: 'triangle',
    imageSize: {width: 720, height: 540},
    shapesAcross: 8,
    jitterRatio: 0.9,
    dropAreaRatio: 0,
    tabs: true,
    suppressTabsBelowEdgeLengthRatio: 0.2,
    seed: 14,
    margin: {width: 0, color: '#000'},
    surface: 'plane',
    mobiusOrientation: null,
});
```

Piece `12` is an untabbed triangle with points approximately:

- `(611.889, 144.553)`
- `(504.030, 95.849)`
- `(604.709, 115.371)`

Its smallest angle is about `13.328` degrees. With tabs enabled, sampled cubic segments `1` and `12` intersect around `(583.789, 117.059)`. This matches the task description: two long sides meeting at a very acute vertex receive tab curves that collide.

I also found boundary-clipped repros quickly, which suggests clipped board edges can make this class of bug easier to trigger, but the interior triangle above is the cleaner case.

## Likely Cause

The existing radius cap is center-distance based:

```ts
let radius = edgeLength * 0.48;
radius = Math.min(radius, (distance(centers[index], centers[other]) - spacingMargin) / 2);
```

That helps keep neighboring tab centers apart, but it does not reserve clearance near a shared polygon vertex. For two long edges meeting at a small angle, the tab centers can be separated enough while the side curves near the acute vertex still cross.

There is also a counterintuitive interaction in `pushTabSegments`:

```ts
const tabStart = add(tabCenter, multiply(tangent, -tab.radius));
const neckDepth = Math.max(tab.radius * 0.2, distance(from, tabStart) / 3);
```

When `radius` is reduced, `tabStart` moves away from the edge endpoint and `distance(from, tabStart)` grows. That can make `neckDepth` larger, so a smaller tab radius can produce a deeper side dip. The dip handles also grow from `distance(from, leftNeck) * 0.38` and `distance(rightNeck, to) * 0.38`, which can make the side curves less gentle exactly when the geometry needs more restraint.

## Fix Direction

I would treat this as a tab-shape constraint problem, not just a radius problem.

Recommended first change:

1. Make `tab.radius` the actual tab footprint along the shared edge.
2. Add straight lead-in and lead-out line segments from `from -> tabStart` and `tabEnd -> to`.
3. Generate the six cubic tab segments only from `tabStart -> tabEnd`.
4. Base `neckDepth`, dip handles, and shoulder/bulge offsets on `tab.radius`, not on the endpoint-to-tab-start gap.

This keeps reduced tabs centered and prevents a radius reduction from making the side dip deeper. It should also preserve existing edge IDs by tagging both the straight and cubic pieces with the same shared `edgeId`.

If that is not enough for extreme cases, add angle-aware endpoint scaling:

- Compute clearance at each shared-edge endpoint from the adjacent polygon sides.
- Store per-end softness/depth caps in `TabSpec`, using the minimum required by both pieces adjacent to the shared edge.
- For small angles, scale down `neckDepth`, `leftDipHandle`/`rightDipHandle`, and possibly `bulgeOffset` on that end.
- If the safe scale falls below a visual threshold, suppress that tab rather than emit a risky curve.

The angle-aware data probably belongs in or near `tabSpecsForSharedEdges`, but that function currently only receives `sharedEdges`, not the source `polygons`. `piecesFromPolygons` has both, so it is the natural place to either pass polygons into tab spec generation or build a shared-edge clearance map.

## Validation Plan

Add a regression helper that flattens cubic paths to short line segments and checks each piece for non-adjacent segment intersections. Exact Bezier intersection math is probably unnecessary for a unit test; a deterministic sampled check is enough to catch this failure mode.

Suggested tests:

- Regression for the concrete triangle Voronoi repro above: piece `12` should have no sampled self-intersection.
- Existing tabbed square, hex, monotile, torus, and mobius cases should still have curved segments and reciprocal neighbors.
- A small fixed-seed sweep for high-jitter triangle Voronoi boards would be useful if runtime stays reasonable.
- Keep the existing edge-id/component-border tests passing, especially because splitting a tabbed shared edge into line + cubic segments changes the number of path segments per edge.

## Open Questions

- Should an impossible tab be suppressed, or should it degrade all the way to a very shallow decorative curve?
    - very shallow is fine
- Is the desired fix limited to triangle Voronoi pieces, or should clipped monotile/boundary pieces receive the same protection?
    - all pieces
- Are straight lead-in/out sections acceptable visually, or should the full shared edge remain curved even when the central tab footprint shrinks?
    - let's keep a curve even if its subtle
- For mobius paired pieces, should the paired edge inherit identical endpoint softness, or is matching the mirrored final path enough?
    - definitely keep the pairs correct
- What tolerance should the self-intersection test use? A sampled check will be practical, but it needs enough subdivisions to avoid false confidence on tight cubic loops.
    - use your judgement. sampled is fine
