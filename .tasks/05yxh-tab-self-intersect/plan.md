# Plan: Gentle Tabs For Acute Pieces

## Decisions

- Unsafe tabs should degrade to very shallow curves rather than being suppressed.
- The protection should apply to all generated piece types, not only triangle Voronoi pieces.
- Do not introduce straight lead-in/out sections as the primary visual shape. The full shared edge may become very subtle, but it should remain curved when a tab is present.
- Mobius paired pieces must remain geometrically correct; paired/mirrored tabs should share compatible radius and gentleness data.
- Sampled self-intersection testing is acceptable. Use enough subdivisions to catch tight cubic crossings without making tests brittle.

## Phase 1: Regression And Geometry Test Harness

Goal: make the current failure reproducible and provide a reusable guard for future tab changes.

1. Add a sampled path-intersection helper in `src/jigsaw/index.test.ts` or a small test-only helper near the existing jigsaw geometry helpers.
   - Convert each piece mask to global drawable segments.
   - Flatten cubic segments into short line segments, likely 24-32 samples per cubic.
   - Check every non-adjacent segment pair for interior intersections.
   - Ignore shared endpoints and immediately adjacent mask segments.
   - Return useful details for assertion messages: piece index, mask segment indexes, and approximate intersection point.

2. Add a failing regression for the known acute interior triangle.
   - Use the concrete repro from `research.md`:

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

   - Assert piece `12` has no sampled self-intersection after the fix.
   - Also assert the piece still has curved geometry, since unsafe geometry should become shallow rather than straight/suppressed.

3. Add broader sampled checks for representative tabbed boards.
   - Existing square Voronoi tab seed.
   - Hex Voronoi tab seed.
   - High-jitter triangle Voronoi seed sweep over a small deterministic range.
   - Monotile tabs, including clipped boundary pieces.
   - Torus and Mobius tabbed boards.

4. Keep existing tests for bounds, reciprocal neighbors, edge IDs, SVG export, component borders, and Mobius mirrored masks.

## Phase 2: Refactor Tab Shape Parameters

Goal: make tab gentleness controllable without breaking the shared-edge matching contract.

1. Extend the internal `TabSpec` shape in `src/jigsaw/generate.ts`.
   - Add per-end gentleness values, for example `startScale` and `endScale`, stored in the edge's canonical orientation.
   - Add an optional overall `profileScale` if adaptive safety needs to shallow an entire tab.
   - Keep `edge`, `center`, `radius`, and `outwardPiece`.

2. Update `pushTabSegments(...)` so tab depth and handles no longer grow from endpoint-to-tab-start distance.
   - Remove the `distance(from, tabStart) / 3` and `distance(rightNeck, to) * 0.38` behavior as the dominant source of depth/handle length.
   - Base `neckDepth`, `shoulderDepth`, `tabDepth`, `tabHandle`, `bulgeSize`, and `bulgeOffset` on `tab.radius` plus the relevant gentleness scale.
   - Cap dip handles by radius so reducing the usable tab profile cannot accidentally make the side curves sharper.

3. Keep the whole shared edge curved.
   - Continue emitting cubic segments from the original span `from` to `to`.
   - When a tab end is unsafe, make that end's cubic almost line-like by using very small normal offsets and conservative handles.
   - Preserve `edgeId` on every emitted segment belonging to the shared edge.

4. Preserve visual matching between neighboring pieces.
   - Both sides of a shared edge must resolve the same endpoint scales, with traversal direction mapped correctly.
   - Existing tab/socket complement behavior should remain controlled by `outwardPiece`.

## Phase 3: Compute Endpoint Gentleness From Piece Geometry

Goal: reduce tab aggressiveness before path generation whenever a shared edge approaches a tight local vertex.

1. Pass enough polygon context into tab spec generation.
   - `piecesFromPolygons(...)` already has `polygons` and `sharedEdges`.
   - Either pass `polygons` into `tabSpecsForSharedEdges(...)` or build a separate map from shared-edge IDs to endpoint safety data before creating `TabSpec`s.

2. For each tabbed shared edge, inspect both adjacent pieces.
   - Locate the polygon side and endpoint corresponding to the shared span.
   - Compute the interior angle at each endpoint from the previous/current/next polygon vertices.
   - Treat clipped board corners and monotile fragments the same way as ordinary Voronoi vertices.

3. Convert angle to a gentleness scale.
   - Use full-strength tabs for comfortable angles.
   - Taper down as the endpoint angle gets acute.
   - Keep a nonzero floor so unsafe tabs become very shallow curves rather than disappearing.
   - Tune the thresholds against the repro and representative board seeds, not against exact area preservation.

4. Combine constraints deterministically.
   - For each shared edge endpoint, use the minimum scale required by either piece that owns the edge.
   - If a Mobius paired edge is present, combine the paired edge scales as well so both paired masks remain compatible.
   - Keep radius pairing behavior unchanged, but apply the same min-combination idea to gentleness.

5. Map scales correctly during path emission.
   - `pushTabSegments(...)` receives an oriented span for the current piece.
   - Resolve which stored `TabSpec` endpoint corresponds to the current `from` and `to`.
   - Use the matching `startScale`/`endScale` for left and right side curves in the emitted path.

## Phase 4: Add A Safety Pass

Goal: catch remaining cases that angle heuristics miss, including boundary-clipped shapes and unusual monotile contacts.

1. Generate tabbed masks with the initial endpoint scales.

2. Run the same sampled self-intersection check used by tests inside tabbed generation, scoped to each piece.
   - Only run this for tabbed boards.
   - Keep the subdivision count moderate for generation, for example lower than or equal to the test helper.
   - Ignore non-tabbed pieces and ordinary shared endpoints.

3. When a piece still self-intersects, identify the implicated tab edge IDs.
   - If both intersecting sampled segments have `edgeId`s, shallow those tab specs.
   - If only one has an `edgeId`, shallow that tab spec.
   - If the intersection involves ambiguous segments, shallow all tab specs on that piece as a conservative fallback.

4. Iterate with a small fixed cap.
   - Rebuild masks after reducing affected `profileScale`s.
   - Stop when no sampled self-intersections remain or the cap is reached.
   - Use a nonzero minimum profile scale so the tab remains a subtle curve.
   - If the cap is reached, prefer the shallowest generated result and let the regression tests decide whether thresholds need tuning.

5. Preserve paired correctness during adaptation.
   - When a tab spec is shallowened, shallow its Mobius paired spec at the same time.
   - Keep shared-edge neighbors complementary by modifying the shared `TabSpec`, not one piece's emitted mask independently.

## Phase 5: Preserve Existing Contracts

Goal: keep the generator's public behavior stable outside the self-intersection fix.

1. Keep output types unchanged.
   - Do not add public fields to `JigsawBoard`, `JigsawPiece`, or `PathSegment`.
   - `TabSpec` and any safety metadata should remain internal to `generate.ts`.

2. Keep tab suppression semantics for genuinely short shared edges.
   - Existing `suppressTabsBelowEdgeLengthRatio` behavior can remain.
   - The new "very shallow" behavior applies to edges that are long enough for a tab but geometrically unsafe at full strength.

3. Preserve deterministic generation.
   - The new scale calculations and safety pass must not consume random numbers.
   - Existing seeds should remain reproducible.

4. Watch edge IDs and component-border behavior.
   - Splitting or changing cubic segments must not remove `edgeId` from tabbed shared-edge segments.
   - Existing component-border tests should continue hiding every segment of a connected shared edge.

5. Preserve Mobius mirroring behavior.
   - Existing mirrored-mask tests should still pass.
   - If mirrored paired masks are copied from source masks, make sure gentleness changes happen before the copy/mirror stage.

## Phase 6: Verification

Run focused core jigsaw tests:

```sh
npm exec vitest -- run src/jigsaw/index.test.ts
```

Run broader checks if the generator or public jigsaw exports changed:

```sh
npm run typecheck
npm run test:dist
```

Manual visual verification:

- Generate a high-jitter triangle Voronoi board with tabs and inspect several acute pieces.
- Generate square Voronoi, hex Voronoi, monotile, torus, and Mobius tabbed boards.
- Confirm risky tabs become subtle curves rather than straight lines or missing tabs.
- Confirm adjacent pieces still visually share complementary tab/socket paths.
- Confirm no tabs are clipped by piece bounds.

## Non-Goals

- No jigsaw document schema changes.
- No user-facing board option changes.
- No change to snapping, neighbor offsets, connection keys, or sub-board behavior.
- No exact symbolic Bezier intersection solver unless sampled checks prove insufficient.
