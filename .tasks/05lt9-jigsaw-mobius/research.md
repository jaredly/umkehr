# Research: Mobius Strip Jigsaw Board

## Goal

Add a `mobius strip` board layout to `examples/react-crdt` jigsaw. The existing `torus` surface wraps in both x and y. The new surface should not x-scroll/wrap, and should y-scroll/wrap with an orientation flip: after panning by one displayed board height, pieces appear mirrored across the y axis and use their back image.

For custom uploads, the source image is twice as tall as the visible board rectangle. Example: a 200x400 image creates a 200x200 visible board. Panning 200 vertical pixels flips every surface piece to the back side. Non-seamless input will show seams, as torus does today.

## Current Architecture

Jigsaw board generation lives in `src/jigsaw`. The reusable generator currently supports:

- `JigsawSurface = 'plane' | 'torus'` in `src/jigsaw/types.ts`.
- Rectangular boards in `src/jigsaw/generate.ts`, where torus adds left/right seam edges and top/bottom seam edges.
- Voronoi boards in the same file, where torus uses periodic Voronoi cells, periodic shared edges, and shortest wrapped deltas.

The React app wrapper lives in `examples/react-crdt/src/apps/jigsaw`:

- `artifacts.ts` wraps core board artifacts, persists custom image artifacts, normalizes board artifacts, and omits `surface` for plane boards.
- `JigsawApp.tsx` exposes the document creation fields: piece count, board type, surface, tabs, optional image upload.
- `JigsawPanel.tsx` owns viewport state, torus sub-canvas panning, drag/drop, snap dispatch, piece rendering, source image decoding, and preview drawing.
- `JigsawMinimap.tsx` renders board bounds, pieces, viewport rect, and torus cut lines.
- `jigsaw.ts` owns gameplay geometry: layout, snapping, placement spaces, torus canonicalization, wrapped distance, and render-copy helpers.
- `jigsaw.test.ts` already has useful torus tests for generation, artifact normalization, surface/outer placement spaces, seam snapping, coordinate canonicalization, render copies, and wrapped snap distance.

State is intentionally small. `JigsawState` stores only:

```ts
positions: Record<string, Coord>;
connections: Record<string, number>;
```

For torus boards, a placed surface component is represented by a normal `{x, y}` coordinate. An `outer: true` flag means the piece/component is outside the wrapped surface and should render in the outer play area.

## Existing Torus Model

Torus has two coordinate layers:

- Outer canvas coordinates for unplaced pieces and pieces outside the surface.
- Surface image coordinates for placed pieces inside the wrapped viewport.

Relevant helpers:

- `placementSpaceForPosition()` treats torus coordinates without `outer: true` as `surface`.
- `canonicalTorusPoint()` wraps both x and y with positive modulo.
- `nearestEquivalentPoint()` picks the wrapped equivalent nearest to a drag reference to avoid jumps.
- `wrappedDistance()` compares snap candidates across both seams.
- `torusPieceCopies()` renders up to 9 copies around the viewport.
- `drawWrappedImageRegion()` wraps image sampling in both x and y when drawing individual piece canvases.
- `torusImageTiles()` draws preview copies around the panned torus viewport.

The key lesson: Mobius should probably be introduced as a generalized surface coordinate layer rather than adding one-off conditionals everywhere `isTorusBoard` appears.

## Proposed Mobius Semantics

Define the visible Mobius board size separately from the source image size:

- Source image: `{width, height}`.
- Visible surface size: `{width: source.width, height: source.height / 2}` for Mobius image uploads.
- Period length along y: visible height.
- Back/front source bands:
  - front samples from source y range `[0, visibleHeight)`.
  - back samples from source y range `[visibleHeight, source.height)`.

Surface position mapping for display should be based on an integer wrap count:

```ts
period = visibleHeight
wrap = floor(y / period)
localY = positiveModulo(y, period)
back = wrap is odd
displayX = back ? width - x : x
displayY = localY
```

Because the task says "mirror them across the y axis", this assumes horizontal mirroring: x becomes `width - x`. The terminology is worth confirming because some people use "mirror across the y axis" to mean left/right mirror, while others may expect a vertical axis drawn through the center of the board.

Neighbor relationships across the top/bottom seam should also flip columns:

- There is no left/right seam.
- Bottom row piece at column `col` connects to top row piece at mirrored column `cols - 1 - col`.
- The seam offset should place the connected piece one period away in y and mirrored in x.
- For rectangular boards, this is straightforward.
- For Voronoi boards, a true Mobius topology is more involved because periodic copies need reflection across y wraps, not just translation. Supporting rectangular first may be a lower-risk path.

For a connected component crossing the Mobius seam, the current `positionsForComponent()` assumes every neighbor relation is a translation offset. Mobius seam adjacency is an orientation-reversing transform, not just `{x, y}`. That is likely the largest modeling gap. Options:

1. Extend neighbor metadata to include an orientation transform (`flipX` or parity delta) in addition to offset.
2. Track piece/component parity in layout, where crossing a Mobius seam toggles front/back orientation.
3. Keep stored coordinates in an unwrapped Mobius covering space and compute render parity from the y period. This handles panning but does not by itself solve connected component layout across the seam unless neighbor offsets are expressed in the same cover.

The cleanest model appears to be unwrapped covering-space coordinates plus a per-neighbor transform/parity for seam edges.

## Rendering Implications

Piece rendering currently passes one `source`, `pieceCenter`, and `bounds` to `PieceCanvas`, which samples via `drawWrappedImageRegion()`.

Mobius likely needs:

- `PieceCanvas` to accept a surface/image sampling mode, or a resolved source transform.
- A way to draw the back image band when parity is odd.
- Horizontal mirroring for the visual piece. This can be done either by CSS transform on the piece view or by drawing mirrored canvas contents. Canvas mirroring may be safer because masks, hit targets, and z-order remain stable, but CSS may be simpler if coordinate math accounts for mirrored bounds.
- Preview drawing that shows only the visible board rectangle, not the full 2x source height.
- For panning, y pan should wrap modulo `2 * visibleHeight` or equivalent parity-aware period. x pan should be clamped/disabled for the surface viewport.

Current torus preview and piece copies render by duplicating a panned image tile grid. Mobius should not use 3x3 tiling. It needs vertical copies only, alternating parity/front/back:

- copy `k = -1, 0, 1` is enough for viewport coverage in most cases.
- odd copies mirror x and sample the back band.
- even copies render front orientation.

## Input Image Sizing

Current upload processing in `JigsawApp.tsx` scales the input image so its longest edge is at most 720, then stores that processed size as the board image size. `initialJigsawArtifacts()` then generates board geometry with exactly that size.

For Mobius uploads, this should change so board geometry uses the displayed board size, while the image artifact/source canvas remains the full front+back size.

Possible representation:

- Add `surfaceSize` or `boardSize` to `JigsawBoard`.
- Keep `imageSize` as the source image size.
- For existing plane/torus boards, `surfaceSize === imageSize`.
- For Mobius, `surfaceSize = {width: imageSize.width, height: imageSize.height / 2}`.

This is more explicit than overloading `imageSize` to sometimes mean source size and sometimes visible board size.

Open detail: stock hue Mobius needs a generated 2x source image. If `JIGSAW_IMAGE_SIZE` remains 720x540, a Mobius board could either display 720x270 with a 720x540 source, or generate a 720x1080 source for a 720x540 visible board. The task wording for uploads points to source height being twice the displayed board, but does not specify stock/default sizing.

## UI / UX Changes

Creation dialog:

- Add `Mobius strip` to the Surface select.
- Validation should accept the new surface.
- Title generation should include `mobius` similarly to `torus`.
- Consider disabling Mobius for Voronoi until generator support is solid, or explicitly support both.

Panel behavior:

- Replace `isTorusBoard` with a broader `surfaceForBoard()` / layout mode check.
- Surface viewport dimensions should use visible surface size, not source image size.
- Panning inside the surface should only affect y. Wheel horizontal delta should not x-scroll the Mobius surface.
- Drops inside the Mobius viewport should store canonical or unwrapped Mobius coordinates consistently.
- Snap distance should use a Mobius-aware distance/transform instead of `wrappedDistance()`.

Minimap:

- Existing torus cut lines show both x and y cut positions.
- Mobius should probably show only the current y seam/cut, plus maybe a visual cue for front/back parity.
- The base board rectangle should be the visible surface size.

## Tests To Add

Core generator tests:

- `isJigsawSurface('mobius')` is true.
- Plane remains omitted on serialization, torus and mobius are preserved.
- Rectangular Mobius boards have no left/right seam neighbors.
- Rectangular Mobius boards connect bottom row to mirrored top row.
- Rectangular Mobius seam neighbors are reciprocal and carry enough transform/parity metadata to lay out components.
- Uploaded 200x400 Mobius image produces visible board size 200x200 and source image size 200x400.

Gameplay geometry tests:

- Mobius canonicalization maps y periods to alternating parity.
- A point after one y period renders with mirrored x and back side.
- Mobius pan ignores/clamps x and wraps y.
- Snap candidates work across top/bottom seam with mirrored columns.
- Connected components crossing the seam lay out coherently and flip parity.

React / smoke tests:

- Surface select can create a Mobius document.
- Mobius viewport is visible and has half-height for a 2x source image.
- Dragging/panning vertically flips rendered pieces to the back side.
- Horizontal surface panning is prevented.
- Preview image shows front/back transition at the seam.

## Implementation Notes

Likely file changes:

- `src/jigsaw/types.ts`: add `mobius` surface and maybe `surfaceSize` / orientation metadata.
- `src/jigsaw/generate.ts`: add surface option handling, rectangular Mobius seam edges, title/validation helpers, and possibly defer Voronoi.
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`: accept/persist/normalize Mobius boards and source-vs-visible sizes.
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`: add UI option and upload sizing rules.
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`: add Mobius coordinate transforms, distance, render copies, and placement-space handling.
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`: generalize torus viewport rendering/panning/drag/drop to surface-specific behavior.
- `examples/react-crdt/src/apps/jigsaw/JigsawMinimap.tsx`: generalize torus cut-line rendering.
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts` and `src/jigsaw/index.test.ts`: add coverage listed above.
- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`: add end-to-end coverage modeled on the existing torus smoke test.

## Open Questions

1. Should Mobius support both rectangular and Voronoi boards in the first implementation, or should Voronoi be disabled until reflection-aware periodic Voronoi generation is designed?
    - both please
2. Should a Mobius stock puzzle display half of `JIGSAW_IMAGE_SIZE.height`, or should stock generation produce a source image twice as tall so the displayed board remains the same size as plane/torus?
    - let's generate a 2x height source image
3. Should uploaded Mobius images with odd heights be rejected, rounded, or accepted with `floor(height / 2)` visible height?
    - cropped to an even height
4. Should we validate or warn when an uploaded Mobius image is not approximately 2:1 height-to-board ratio? The task implies any upload is interpreted as front+back, not validated for aesthetic continuity.
    - it's fine
5. Should piece backs use the second half of the uploaded image exactly, or should there be a fallback generated back image when no custom upload is provided?
    - if no image is uploaded, we generate a double height image. I'm not sure what your question is.
6. Does "mirror them across the y axis" definitely mean horizontal mirror (`x -> width - x`)?
    - yeah, it's doing the mobius strip thing
7. Should x-wheel deltas over the Mobius surface be ignored entirely, or transferred to the outer canvas pan?
    - ignored
8. Should stored surface coordinates be canonicalized to one 2-period band, or kept unwrapped to preserve nearest-equivalent drag continuity?
    - whatever we're doing for the torus
9. How should connected component orientation be represented in persisted board artifacts: neighbor transform metadata, derived seam rules, or a new topological helper layer?
    - the neighbor information should include a flip {x: bool, y: bool} in addition to an offset
