# Research: Connected Component Borders Without Inner Lines

## Task

`examples/react-crdt`: add an in-code-constant-controlled mode, on by default, where a connected jigsaw component draws only the border around the whole component and does not draw borders between pieces inside that component.

## Current Rendering Path

- The live jigsaw renderer is `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`.
- `JigsawBoard` builds a `layout` with `buildPuzzleLayout(board, state, {positionVersions})` from `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`.
- `layout.components`, `layout.pieceToComponent`, and `layout.anchors` already describe connected components. These are used for dragging whole components and z-index ordering.
- `renderPiece` resolves the current piece's component and passes shape data into `JigsawPieceView`.
- `JigsawPieceSvg` currently computes one full mask path with `svgPathForPieceBounds(mask, bounds)` and renders:
  - the clipped image/background,
  - `<path className="jigsawPieceBorder" d={path} ... />`,
  - `<path className="jigsawPieceHit" d={path} ... />`.
- Because each piece strokes its full mask independently, a snapped/connected component still shows every shared edge as an inner line.

## Useful Existing Logic

- `src/jigsaw/svg.ts` already has geometry for turning masks into individual edges and matching reversed shared edges:
  - `absoluteEdgesForMask`
  - `matchingEdgeRuns`
  - `edgesMatchReversed`
  - `reverseEdge`
  - `svgPathForEdgeRun`
- That code is currently private to SVG export. `src/jigsaw/index.ts` only exports `jigsawBoardToSvg` and `svgPathForMask`.
- The existing SVG helper deduplicates edges for cutting output by drawing one path for each shared edge. This task needs the related but different operation: hide shared edges when both sides are in the same connected component, while still drawing all component exterior edges.

## Recommended Approach

Add a constant near the other `JigsawBoard.tsx` rendering constants:

```ts
const drawOnlyConnectedComponentOuterBorders = true;
```

Then keep fill, image clipping, hit-testing, dragging, and accessibility per piece, but make the visible border path conditional:

1. Compute component-aware border paths for each piece.
   - Single-piece components keep the current full `svgPathForPieceBounds(mask, bounds)`.
   - Multi-piece components get a path made only from that piece's mask edges that are not shared with another piece in the same component.

2. Pass the resulting `borderPath` into `JigsawPieceView` / `JigsawPieceSvg`.
   - The clip path and hit path should keep using the full piece path.
   - Only `.jigsawPieceBorder` should use the filtered border path.
   - If a piece has no visible exterior edge in an unusual fully-surrounded case, omit the border path or render it with an empty `d`; hit-testing must remain unchanged.

3. Build or expose a structured edge helper instead of parsing SVG strings.
   - Best long-term shape: move the reusable edge code from `src/jigsaw/svg.ts` into an exported core helper such as `src/jigsaw/edges.ts`, then let both SVG export and React rendering use it.
   - Lower-risk local shape: copy a small local helper into `JigsawBoard.tsx` first, then refactor to shared core if the behavior stabilizes. This avoids changing public core exports during the UI experiment.

4. Prefer component membership over only direct connection keys.
   - If two adjacent physical pieces are in the same connected component through another path, their relative positions should already be solved by `positionsForComponent`, so the visual should treat their shared border as internal.
   - If the desired behavior is only "hide directly snapped edge lines", use `layout.connections` instead. That is simpler, but does not fully match "border around the whole component."

## Implementation Notes

- The current edge matcher in `src/jigsaw/svg.ts` works in canonical board coordinates using `piece.center`. For per-piece SVG rendering, border edge paths need to be returned in each piece's local SVG coordinate system: `mask point - bounds.left/top`.
- A helper can produce `Map<number, string>` for the current `layout.components`:
  - precompute canonical edges for all board pieces,
  - for each component, mark any pair of reversed matching edges as internal,
  - convert each unmarked edge run back to a local path for the owning piece.
- Use `useMemo` in `JigsawBoard` so border paths are recomputed only when `board` or `layout.components` changes.
- `areJigsawPieceViewPropsEqual` must include the new `borderPath` prop, otherwise memoized pieces may not update after a snap.
- CSS probably does not need a change because `.jigsawPieceBorder` already styles the path and is pointer-events none.
- Snap pulse animation currently animates the whole piece SVG, so it will continue to work even when only exterior border segments are visible.

## Surface / Mobius Considerations

- Plane, outer-board, and sub-board rendering should be straightforward because pieces share a canonical non-rotated coordinate system.
- Torus and Mobius boards can render wrapped/copy positions. A canonical component border helper may leave a line at a wrap boundary that is internally connected through the surface.
- Existing Mobius handling also has effective connections and paired-piece derived positions. The component definition from `buildPuzzleLayout` includes `effectiveConnections`, so visual grouping should use `layout.components`, but edge matching across mirrored/wrapped copies needs a targeted check.
- A pragmatic first pass can apply the mode to all boards using canonical matching, then add tests/adjustments for torus and Mobius seams if visual inspection shows unwanted boundary lines.

## Test Plan

- Add unit tests for the edge helper using deterministic square Voronoi boards:
  - disconnected pieces keep full border paths,
  - a two-piece connected component hides the one shared edge,
  - a fully connected 4x3 rectangular board draws only the outer rectangle segments,
  - tabbed shared edges are suppressed as whole curve runs, not partial fragments.
- Add at least one test with a component connected through a path where adjacent same-component pieces do not have a direct connection, if that behavior is chosen.
- Keep existing smoke coverage in `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`; the initial disconnected board should still have `.jigsawPieceBorder` elements.
- Manually or via Playwright screenshot, verify a snapped component has no visible internal line while pieces remain draggable by their full shape.
- If torus/Mobius support is expected, add focused tests for a component connected across a wrap/seam.

## Open Questions

- Should the mode hide borders between any physical neighbors in the same connected component, or only the edges represented by explicit/effective snapped connections?
    - any neighbors that share edges. seems like we should be able to have edge ids be produced at board creation time
- Should torus and Mobius wrap/seam edges be treated as internal when connected across the surface, or is canonical-board exterior drawing acceptable for the first pass?
    - yes
- Should this mode affect all jigsaw surfaces and sub-boards immediately, or only the standard plane/outer rendering until wrap cases are verified?
    - all surfaces
- Should the shared edge helper become part of the public `src/jigsaw` API, or stay local to the React example while the feature is experimental?
    - probably part of the jigsaw api
- Is the in-code constant meant to be permanent feature gating, or just a temporary development toggle before removing the old inner-line behavior?
    - might be permanent, might move to a user-visible toggle at some point
