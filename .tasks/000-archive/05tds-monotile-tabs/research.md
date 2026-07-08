# Research: Monotile Tabs

## Task

`examples/react-crdt/src/apps/jigsaw` monotile tabs are wrong in two visible ways:

- Some shared edges do not get tabs.
- When one side of one tile is shared by two sides of two separate tiles, the long side gets no tabs, but it should behave as two edge fragments and get two tabs.

## Relevant Code

The React app uses the shared jigsaw generator:

- `examples/react-crdt/src/apps/jigsaw/artifacts.ts` imports `generateJigsawBoard` from `src/jigsaw/index.ts`.
- `src/jigsaw/index.ts` re-exports `generateJigsawBoard` from `src/jigsaw/generate.ts`.
- Monotile generation happens in `generateMonotileJigsawBoard` in `src/jigsaw/generate.ts`.

The important monotile path is:

1. `buildHatPatch(...)` creates hat polygons.
2. `clipPolygonToRect(...)` optionally clips them to the board image bounds.
3. `sharedEdgesForAllPolygons(polygons)` finds shared polygon edges.
4. `neighborsFromSharedEdges(...)` converts shared edges into piece neighbor offsets.
5. `piecesFromPolygons(...)` builds each piece mask.
6. `tabSpecsForSharedEdges(...)` chooses tabs.
7. `tabbedPolygonToMask(...)` replaces matching polygon sides with cubic tab geometry.

Relevant source locations:

- `src/jigsaw/generate.ts:104` starts monotile board generation.
- `src/jigsaw/generate.ts:121` computes `sharedEdges`.
- `src/jigsaw/generate.ts:122` computes `neighbors`.
- `src/jigsaw/generate.ts:1146` computes `tabSpecs`.
- `src/jigsaw/generate.ts:1412` asks `sharedEdgeForPolygons(...)` for a single edge per polygon pair.
- `src/jigsaw/generate.ts:1670` creates tab specs.
- `src/jigsaw/generate.ts:1688`, `1704`, `1720`, and `1729` key tab specs by unordered piece pair only.
- `src/jigsaw/generate.ts:1788` walks original polygon sides.
- `src/jigsaw/generate.ts:1791` looks up at most one tab for the whole current side.
- `src/jigsaw/generate.ts:1899` only matches a tab when the polygon side endpoints exactly match the shared edge endpoints.

## Findings

The issue appears to be in `src/jigsaw/generate.ts`, before the board reaches the React app.

`sharedEdgeForPolygons(...)` returns only the first overlapping segment for a pair of polygons. `sharedEdgesForAllPolygons(...)` therefore records at most one shared edge per unordered piece pair, even when hat monotile geometry has multiple separate or multi-segment contacts between the same two pieces.

`tabSpecsForSharedEdges(...)` also assumes one edge per unordered piece pair. It uses `edgeKey(edge.a, edge.b)`, so even if `sharedEdges` contained multiple contacts between the same pieces, later tab specs would collide or be skipped by `visited`.

`tabbedPolygonToMask(...)` assumes a tab consumes an entire existing polygon side. That fails when a long side is partially shared with one neighbor, or split between two neighbors. In that case the tab spec endpoints are a subsegment of the polygon side, and `pointsMatchUnordered(...)` returns false, so the long side remains a plain line.

This directly explains the user-visible "one edge matched with two edges" failure: the long side has to be split at the shared subsegment boundaries before tabs can be attached independently.

I also ran a read-only diagnostic against the current built monotile generator with the existing `monotile-tabs` seed:

- 77 pieces
- 404 actual polygon-edge overlaps
- 174 unique unordered overlap pairs
- 174 exported unordered neighbor pairs
- 137 piece pairs with more than one actual overlap
- 27 piece sides shared by more than one neighbor segment
- 51 overlaps where at least one side would need splitting before exact endpoint matching can work

Those numbers are consistent with the current code collapsing geometry too early.

## Snap Model Impact

Current snap state is piece-pair based:

- `examples/react-crdt/src/apps/jigsaw/schema.ts:11` stores `connections: Record<string, number>`.
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts:172` creates connection keys as `${from}:${to}`.
- `snapCandidates(...)` iterates `board.pieces[from].neighbors`, but stores candidates in a map by piece-pair key.
- `neighborRelation(...)` uses `.find((neighbor) => neighbor.piece === to)`, so duplicate neighbor entries for the same piece pair collapse to the first relation.

For the two-neighbor split-side case, piece-pair snapping may still be enough because each neighbor is a distinct piece. For multiple contacts between the same two pieces, one piece-pair connection is enough to align their centers, but it cannot represent "this specific edge fragment connected" separately.

So the visual tab fix can probably preserve the existing state model if all contacts between the same two pieces imply the same piece-to-piece offset. An edge-aware snap model would be a larger schema/state change.

## Likely Fix Shape

A conservative fix is to make geometry atomic before tab generation:

1. Collect all overlapping polygon-side spans, not just the first span for each polygon pair.
2. Split polygon sides at every shared span boundary.
3. Recompute shared edges from the split polygons.
4. Give each shared edge/contact a stable identity that includes piece ids and segment endpoints or side/span indexes, not just unordered piece pair.
5. Key tab specs and `visited` by that edge/contact identity.
6. Keep `JigsawNeighbor` piece-based unless edge-aware snapping is explicitly desired.

If polygons are split before `tabbedPolygonToMask(...)`, much of the existing tab drawing code can continue to work because each shared fragment becomes an exact polygon side.

The fix should also avoid adding tabs to board-boundary edges introduced by clipping. Only edges shared by two pieces should get tabs.

## Test Ideas

Add generator-level tests in `src/jigsaw/index.test.ts`; the bug is below the React app.

Useful tests:

- A regression for `monotileOptions({tabs: true, seed: 'monotile-tabs'})` that finds split-side contacts from the untabbed board and asserts the corresponding tabbed board has curved geometry for each long-enough shared fragment.
- A regression that detects multiple contacts between the same two monotile pieces and verifies tab spec generation does not collapse them to one unordered piece-pair key.
- A SVG/cutting regression through `jigsawBoardToSvg(...)` to make sure matching tabbed edges deduplicate as reversed paths instead of producing one tabbed side plus one straight side.
- Existing Voronoi, torus, and mobius tests should still pass; changes to `SharedEdge` identity may affect mobius paired-edge tab mirroring.

## Open Questions

- Should every monotile shared fragment get a tab, or should very short fragments still respect the current monotile suppression threshold (`referenceLength * 0.08`)?
    - short fragments should respect the suppression threshhold
- For multiple contacts between the same two pieces, should the puzzle show one tab per contact, or should contiguous collinear contacts be merged into one larger tabbed edge?
    - contiguous collinear contacts should be merged
- Is piece-pair snapping acceptable after the visual geometry is fixed, or should connection keys become edge/contact-aware?
    - yeah sorry the snapping bit wasn't actually an issue
- If connection keys become edge-aware, what migration should apply to existing jigsaw documents with `${from}:${to}` keys?
    - don't make them edge aware
- Should `JigsawNeighbor` grow an optional edge/contact id so snap diagnostics and future UI can explain which shared fragment is being considered?
    - no don't
- Is cutting-SVG correctness part of acceptance for this task, or is the immediate goal only in-app visual/snap behavior?
    - we just need tabs to match
