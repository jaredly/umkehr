# Research: SVG Renderer for Jigsaw Piece Borders

## Task

`examples/react-crdt`: try an SVG renderer for the jigsaw puzzle, with the main goal of drawing a border around puzzle pieces.

## Current Rendering Path

The live board is in `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`.

Important flow:

- `JigsawBoard` computes board state, local layout, drag projection, torus/Mobius copies, sub-board projections, z-index, snap pulse state, and viewport transforms.
- `renderPiece(...)` creates one `JigsawPieceView` per visible piece or piece copy, including torus/Mobius copies.
- `JigsawPieceView` renders an absolutely positioned `<button className="jigsawPiece">`.
- The button currently contains one `PieceCanvas`.
- `PieceCanvas` creates a high-DPI `<canvas>`, calls `drawMaskPath(context, mask, bounds)`, clips to the piece mask, and draws the image region into the clipped path.
- The mask path is local to the piece center, so canvas rendering subtracts `bounds.left` and `bounds.top` before drawing.
- Torus and Mobius do not change that element shape: they still render each visible piece/copy as its own button containing its own canvas. The special torus/Mobius code is in how that per-piece canvas samples the source image region.

The CSS in `examples/react-crdt/src/style.css` gives `.jigsawPiece` absolute layout through CSS variables, keeps overflow visible, and animates `.jigsawPieceCanvas` during snap pulses.

This means the piece border can be added at the `JigsawPieceView` / `PieceCanvas` boundary without changing the layout, CRDT state, drag math, snapping, z-index, torus/Mobius projection, or sub-board behavior.

## Existing SVG Support

There is already reusable jigsaw SVG code in `src/jigsaw/svg.ts`, exported from `src/jigsaw/index.ts`:

- `svgPathForMask(mask, center = {x: 0, y: 0})` converts the generated piece mask to SVG path data.
- `jigsawBoardToSvg(board, options)` emits a static full-board SVG.
- `jigsawBoardToSvg` can emit per-piece paths, deduplicated edge paths, or both.
- The exporter uses `fill="none"`, stroke options, rounded joins/caps, and `vector-effect="non-scaling-stroke"`.

The example app already consumes this:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.tsx` uses `jigsawBoardToSvg` for the creation preview and download.
- `examples/react-crdt/src/apps/jigsaw/JigsawMinimap.tsx` hand-builds SVG paths for the minimap using the same mask data.

The static exporter cannot be dropped directly into the live board because the live board positions individual pieces dynamically, duplicates torus/Mobius pieces, renders sub-board panels, and needs pointer-friendly per-piece elements. The path conversion pieces are still directly useful.

## Recommended First Pass

Use a hybrid renderer first:

Keep the existing canvas for clipped image rendering, and add an SVG outline overlay inside each `JigsawPieceView`.

Sketch:

```tsx
<PieceCanvas ... />
<svg
    className="jigsawPieceSvg"
    viewBox={`0 0 ${bounds.width} ${bounds.height}`}
    width={logicalWidth}
    height={logicalHeight}
    aria-hidden="true"
>
    <path className="jigsawPieceBorder" d={pathData} />
</svg>
```

The path data should be converted into piece-local coordinates. The current canvas code does this manually by subtracting `bounds.left` and `bounds.top`; the SVG equivalent can use the existing helper as:

```ts
svgPathForMask(mask, {x: -bounds.left, y: -bounds.top})
```

or wrap that in a small local helper such as `svgPathForPieceBounds(mask, bounds)`.

Suggested CSS:

```css
.jigsawPieceSvg {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
}

.jigsawPieceBorder {
    fill: none;
    stroke: rgb(15 23 42 / 72%);
    stroke-linejoin: round;
    stroke-linecap: round;
}
```

This satisfies the border goal with low implementation risk. It also makes it easy to tune stroke color, opacity, width, and active/snapped styles without disturbing image rendering.

## Shared Surface Atlas

A better route for an actual SVG image renderer is to rasterize the source surface once, then have every SVG piece clip from that shared image.

For Mobius specifically:

- Render a Mobius display atlas to one offscreen canvas.
- For vertical Mobius, make it `surfaceSize.width x surfaceSize.height * 3`.
- For horizontal Mobius, make it `surfaceSize.width * 3 x surfaceSize.height`.
- Draw the three visible Mobius periods into that atlas using the same mirrored band logic that `drawMobiusWrappedImageRegion(...)` already uses.
- Convert that atlas canvas to one Blob/Object URL.
- Render each piece as SVG with a local clip path and an `<image href={mobiusAtlasUrl}>` offset so the piece samples from the correct atlas coordinates.

That avoids one object URL per piece and keeps Mobius wrapping out of SVG proper. SVG only needs to position one raster atlas behind a piece-shaped clip path.

This also maps well to the current visual model: `mobiusPieceCopiesForRender(...)` already decides which piece copies are visible and reports each copy's `period`/`back` metadata. The atlas can represent the same three periods currently drawn by `SolvedImageCanvas`, while each piece SVG clips a rectangle-sized view of that atlas.

The same idea generalizes:

- Plane boards can use a single source image URL.
- Torus boards can use a `3 x 3` tiled atlas.
- Vertical Mobius boards can use a `1 x 3` atlas.
- Horizontal Mobius boards can use a `3 x 1` atlas.

Implementation notes:

- The atlas cache key should include source image identity, board identity, surface type, surface size, Mobius orientation, and backing scale.
- The atlas URL lifecycle is simpler than per-piece URLs, but it still needs `URL.revokeObjectURL(...)` cleanup when replaced.
- Pieces should keep their current button wrapper and absolute positioning; only the inside renderer changes from canvas to SVG.
- For Mobius, the first implementation should probably mirror the current `mobiusImageTiles(...)` / `drawMobiusWrappedImageRegion(...)` behavior exactly, then simplify if tests prove the atlas math is equivalent.

## Fallback: Rasterized Piece URLs

One viable bridge to "SVG pieces" is:

1. Draw each piece/copy to an offscreen canvas using the existing `PieceCanvas` drawing logic.
2. Convert that canvas to a `Blob`.
3. Create a URL with `URL.createObjectURL(blob)`.
4. Render the piece as SVG with an `<image href={pieceUrl}>` plus an SVG `<path>` border.

That would produce stable image URLs for SVG to consume, and it avoids having to encode torus/Mobius image wrapping directly in SVG. In that shape, the current canvas renderer becomes a rasterization step rather than the DOM renderer.

The tradeoffs:

- `canvas.toBlob(...)` is async, so the piece needs a loading/previous-image state.
- Object URLs need explicit `URL.revokeObjectURL(...)` cleanup when a piece image is replaced or unmounted.
- The cache key is larger than just `piece`: it should include the source image identity, board identity, piece index, copy/source band, Mobius surface info, background color, and backing scale.
- Re-encoding every piece as a PNG/WebP can add CPU work and memory pressure, especially for 120/600+ piece boards and torus/Mobius duplicate copies.
- If the rasterized image is already clipped to alpha, SVG clipping is not required for the image itself; SVG mainly supplies the border and DOM shape.
- If the rasterized image is rectangular and SVG does the clip, plane boards are straightforward, but torus/Mobius wrapped copies still need either rasterized per-piece/copy URLs or a more complex tiled/mirrored SVG image setup.

This is a fallback if the shared atlas math turns out to be awkward for a surface or copy type. It is heavier than the atlas approach because it creates many URLs instead of one surface URL.

## Why Not Full SVG Image Sampling Immediately

A full SVG renderer would replace each per-piece `PieceCanvas` with SVG clipped image rendering that samples from a shared image source directly. That is possible for simple plane boards, but it gets complicated quickly:

- The current source image is an `HTMLCanvasElement`, not a stable image URL.
- The source canvas can be turned into a Blob/Object URL once for plane boards, or into a shared tiled atlas URL for torus/Mobius boards as described above. That is workable, but it adds lifecycle and cache management.
- Torus wrapping is currently implemented inside each piece canvas by drawing repeated image chunks.
- Mobius rendering is also per piece/copy today, but a shared Mobius atlas should let SVG use one `<image>` plus clip paths instead of reimplementing mirrored wrapping per piece.
- Custom image artifacts are loaded into canvas before piece rendering; a full SVG path would need a parallel image source strategy.

For the stated border goal, an SVG outline overlay gives most of the value while preserving the proven image path.

## Border Semantics

There are two different "border" interpretations:

1. Per-piece outline
   - Every visible piece gets its own outline path.
   - This is easy, works for unplaced pieces, placed pieces, torus/Mobius copies, and sub-boards.
   - When two connected pieces touch, their shared edge may appear as two overlapping strokes.

2. Deduplicated seams
   - Shared edges are drawn once for assembled regions or the full board.
   - `src/jigsaw/svg.ts` already has static deduplicated edge logic for a generated board.
   - Dynamic live deduplication is harder because pieces move independently, components can be partially connected, and torus/Mobius copies can duplicate the same logical edge.

Recommendation: start with per-piece outlines. If the goal becomes "single-pixel seams inside solved/connected components", treat that as a second phase.

## Implementation Notes

- Reuse `svgPathForMask` from `src/jigsaw/index.ts` rather than duplicating the minimap's local helper.
- Compute path strings per board/piece where practical, not on every pointer movement. The board artifact is stable until a new puzzle is created or loaded.
- Keep `pointer-events: none` on the SVG overlay so dragging still starts from the button.
- Keep the button as the interactive element so Playwright selectors and accessibility labels remain stable.
- Set SVG `overflow: visible` so centered strokes are not clipped at the bounds edge.
- Decide whether stroke width is in board units or screen pixels. The outer board zoom is a CSS transform, so `vector-effect="non-scaling-stroke"` may need verification in the live HTML/CSS transform context. If stroke must stay screen-constant, pass `viewport.zoom` or a CSS variable and set stroke width as `desiredPx / viewport.zoom`.
- Include the outline in the snap pulse styling if the pulse should affect both image and border. Otherwise the border can remain stable while the canvas pulses.
- If the outline is added to every torus/Mobius copy, keep `aria-hidden` behavior unchanged for non-primary copies.

## Test Plan

Focused checks:

- Unit test a small helper that converts `mask + bounds` to local SVG path data, if a new helper is added.
- Existing jigsaw smoke tests should continue to pass because `.jigsawPiece` stays as the button.
- Add or extend a smoke assertion that visible pieces contain an SVG path with the border class.
- Manually or visually verify plane, torus, Mobius vertical, Mobius horizontal, monotile, and custom image puzzles.
- For performance, sanity check a larger puzzle such as 120 or 600 pieces. The overlay adds one SVG and one path per visible piece/copy.

Useful commands:

```sh
cd examples/react-crdt
npm exec vitest -- src/apps/jigsaw
npm run test:e2e:smoke -- tests/smoke/jigsaw-solo.spec.ts
```

## Open Questions

- Is a hybrid canvas-image plus SVG-outline renderer enough for this task, or should the first implementation replace piece image rendering with SVG backed by shared surface atlases?
    - no let's go full svg
- Should borders be per-piece outlines, or should connected pieces use deduplicated seams so shared edges are drawn only once?
    - per-piece is fine for now
- Should border width stay constant on screen while zooming, or scale with the puzzle geometry?
    - let's try consistent on-screen
- What default border style is desired: always visible dark outline, subtle translucent outline, hover/drag-only outline, or user-toggleable?
    - always visible dark
- Should unplaced pieces, placed pieces, torus/Mobius duplicate copies, and sub-board pieces all use the same border style?
    - yeah
- Should the solved preview image also show puzzle borders, or only individual draggable pieces?
    - only draggable pieces
- Is exact mask-based pointer hit testing in scope? The current piece button is rectangular, and an SVG overlay can preserve that behavior.
    - mask-based would be great

## Proposed Next Step

If the goal is the smallest change that enables piece borders, implement the hybrid SVG outline overlay first. It is small, locally scoped to `JigsawBoard.tsx` and `style.css`, reuses existing mask data, and preserves existing behavior.

If the goal is to actually try an SVG image renderer, start with the shared atlas approach: one source URL for plane boards, a `3 x 3` atlas for torus boards, and a `1 x 3` or `3 x 1` atlas for Mobius boards. Then each piece can be a button containing SVG with a clipped `<image>` plus a border path.
