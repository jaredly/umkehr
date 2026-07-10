# Plan: Full SVG Jigsaw Piece Renderer

## Decisions

- Replace the draggable piece image renderer with SVG, not a canvas-plus-outline hybrid.
- Keep each piece as an absolutely positioned interactive element in the existing board layout.
- Use shared raster atlases as SVG `<image>` sources:
  - plane: one source image URL
  - torus: one `3 x 3` tiled atlas
  - vertical Mobius: one `1 x 3` atlas
  - horizontal Mobius: one `3 x 1` atlas
- Draw per-piece borders for now. Do not deduplicate shared seams yet.
- Use an always-visible dark border for all draggable pieces, including unplaced pieces, placed pieces, torus/Mobius copies, and sub-board pieces.
- Keep border width visually consistent on screen while zooming.
- Do not add puzzle borders to solved preview images.
- Add mask-based pointer hit testing for piece dragging.

## Phase 1: Extract Path and Image Source Primitives

Target files:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `src/jigsaw/svg.ts` if a shared helper needs to be exported

Work:

- Reuse `svgPathForMask(mask, offset)` from `src/jigsaw/index.ts` for piece SVG paths.
- Add a small local helper for piece-local paths:

```ts
function svgPathForPieceBounds(mask: PathSegment[], bounds: PieceBounds) {
    return svgPathForMask(mask, {x: -bounds.left, y: -bounds.top});
}
```

- Keep the current `drawMaskPath(...)` helper available until the SVG renderer and atlas code no longer need it.
- Add a stable way to identify the current source canvas for atlas cache invalidation. The cache key should account for at least:
  - board object identity or board title/piece geometry identity
  - `sourceImage` object identity
  - board surface type
  - `surfaceSize`
  - Mobius orientation
  - backing scale if atlas pixels are device-scaled

## Phase 2: Build Shared Atlas URLs

Target file:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`

Work:

- Add a hook like `useJigsawImageAtlas(...)` that returns:

```ts
type JigsawImageAtlas =
    | {kind: 'plane'; url: string; width: number; height: number; scale: number}
    | {kind: 'torus'; url: string; width: number; height: number; tileWidth: number; tileHeight: number; scale: number}
    | {
          kind: 'mobius';
          url: string;
          width: number;
          height: number;
          surfaceWidth: number;
          surfaceHeight: number;
          orientation: 'vertical' | 'horizontal';
          firstPeriod: number;
          scale: number;
      };
```

- Convert atlas canvases with `canvas.toBlob(...)` and `URL.createObjectURL(...)`.
- Revoke old URLs in cleanup when the atlas changes or the component unmounts.
- Plane atlas:
  - Use the current `sourceImage` as the source.
  - Either convert it directly to one object URL or draw it into an atlas canvas first for consistent lifecycle.
  - Keep piece `backgroundColor` handling inside the SVG piece, because monotile/edge pieces may need color outside the source image.
- Torus atlas:
  - Create a canvas of `surfaceSize.width * 3` by `surfaceSize.height * 3`.
  - Draw the source image in a `3 x 3` grid.
  - Treat atlas coordinate `(surfaceSize.width, surfaceSize.height)` as logical source coordinate `(0, 0)`.
- Mobius atlas:
  - Create a vertical atlas of `surfaceSize.width x surfaceSize.height * 3` for vertical Mobius.
  - Create a horizontal atlas of `surfaceSize.width * 3 x surfaceSize.height` for horizontal Mobius.
  - Base the period window on the current Mobius pan, mirroring the current `mobiusImageTiles(...)` behavior.
  - Draw each period into the atlas using the same reflection semantics currently used by `drawMobiusWrappedImageRegion(...)` / `SolvedImageCanvas`.
  - Track `firstPeriod` so a rendered piece copy can map its `copy.period` to the correct atlas band.

Verification for this phase:

- Add focused unit tests for atlas dimensions and period metadata if helpers are extracted.
- Use temporary debug rendering if needed to compare the Mobius atlas against the current solved preview.

## Phase 3: Replace `PieceCanvas` With `JigsawPieceSvg`

Target files:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/style.css`

Work:

- Replace `PieceCanvas` inside `JigsawPieceView` with a new `JigsawPieceSvg`.
- The new component should render:
  - an `<svg>` sized to the piece bounds
  - a `<clipPath>` using the piece-local mask path
  - optional background color rect inside the clip
  - one `<image href={atlas.url}>` positioned so the atlas samples the same pixels the current canvas renderer samples
  - a top-level border `<path>`
  - a transparent filled hit path for pointer targeting

Plane mapping:

- Current canvas source coordinate is:

```ts
const sourceX = pieceCenter.x + bounds.left;
const sourceY = pieceCenter.y + bounds.top;
```

- For a plane atlas whose origin is source `(0, 0)`, set the SVG image offset to `x={-sourceX}`, `y={-sourceY}`.

Torus mapping:

- If the atlas origin represents logical source `(-surfaceWidth, -surfaceHeight)`, set image offset to:

```ts
x={-sourceX - surfaceWidth}
y={-sourceY - surfaceHeight}
```

- Use the `3 x 3` atlas so pieces crossing a torus boundary can clip without per-piece wrapping.

Mobius mapping:

- Pass Mobius copy metadata from `mobiusPieceCopiesForRender(...)` through `renderPiece(...)` into `JigsawPieceSvg`.
- Use `copy.period - atlas.firstPeriod` to choose the atlas band.
- For vertical Mobius, offset the image by the band Y position.
- For horizontal Mobius, offset the image by the band X position.
- Verify against existing canvas screenshots because the current Mobius reflection path is subtle.

Border:

- Use a dark stroke, round joins/caps, and no fill.
- Keep the same border style for every draggable piece/copy.
- To keep stroke width visually consistent under the board zoom, pass an effective render scale:
  - main board and torus/Mobius surface pieces: `viewport.zoom`
  - sub-board pieces: `1`
- Set stroke width to approximately `desiredScreenPx / renderScale`.
- Also use `vector-effect="non-scaling-stroke"` where it helps, but do not rely on it alone because the board uses a CSS transform on an ancestor.

## Phase 4: Add Mask-Based Pointer Hit Testing

Target file:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`

Work:

- Keep the outer element as a button if possible so existing role/name behavior and tests remain stable.
- Prevent the rectangular button box from being the pointer target.
- Make the SVG hit path the pointer target instead:
  - path `d` equals the piece mask
  - `fill="transparent"`
  - `pointer-events` should target the filled shape, not the SVG bounding box
- Update the pointer-down handler so it can receive the piece id from the SVG hit path or from a closure. Do not depend on `event.currentTarget.dataset.piece` being the button if the path becomes the target.
- Keep keyboard focus behavior reasonable. Pointer hit testing can be mask-based while keyboard interaction still focuses the piece button.
- Preserve read-only behavior by disabling pointer hit paths or making the handler no-op when `readOnly` is true.

Verification for this phase:

- Dragging from inside the visible piece shape should still move the piece.
- Dragging from a transparent corner inside the old rectangular button bounds should not start a piece drag.
- Panning should still work when pointer-down happens outside piece masks.

## Phase 5: Preserve Existing Board Behavior

Target files:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/style.css`

Work:

- Keep existing layout inputs untouched:
  - `left`
  - `top`
  - `width`
  - `height`
  - `zIndex`
  - `placed`
  - `active`
  - `snapped`
  - `copyPrimary`
  - `aria-hidden` for non-primary copies
- Keep `JigsawMinimap` unchanged unless an import cleanup is needed.
- Keep `SolvedImageCanvas` rendering without piece borders.
- Update snap pulse CSS to animate the SVG image/border in the same spirit as the old `.jigsawPieceCanvas` animation.
- Remove `PieceCanvas` only after all piece rendering paths are migrated. Some drawing helpers may remain for atlas generation.

## Phase 6: Tests and Validation

Unit/component checks:

- Add a helper test for `svgPathForPieceBounds(...)` if it lives outside the component.
- Add atlas helper tests if atlas creation is factored into pure functions:
  - plane dimensions
  - torus dimensions
  - vertical Mobius dimensions and `firstPeriod`
  - horizontal Mobius dimensions and `firstPeriod`

DOM/e2e checks:

- Extend jigsaw smoke coverage to assert draggable pieces render SVG instead of piece canvases:

```ts
await expect(page.locator('.jigsawPiece svg .jigsawPieceBorder').first()).toBeVisible();
```

- Add a mask-hit test:
  - find a piece with a transparent corner in its bounding box
  - pointer down in that corner should not drag the piece
  - pointer down in the filled path should drag the piece

- Run existing coverage:

```sh
cd examples/react-crdt
npm exec vitest -- src/apps/jigsaw
npm run test:e2e:smoke -- tests/smoke/jigsaw-solo.spec.ts
```

Manual or screenshot checks:

- Plane Voronoi puzzle
- Monotile puzzle with background color around image edges
- Torus puzzle, including pieces near wrap boundaries
- Vertical Mobius puzzle, including panning across periods
- Horizontal Mobius puzzle
- Custom image puzzle
- Larger puzzle, at least 120 pieces, to check atlas memory and SVG DOM performance

## Risks

- Mobius atlas coordinate mapping is the highest-risk part. Implement it behind a small mapping helper and verify it against the current visual behavior before deleting canvas rendering.
- Constant screen-width strokes may need tuning because the board zoom is a CSS transform on an ancestor, not an SVG transform inside the piece.
- Mask-based hit testing through a button-contained SVG may need browser verification. If a button wrapper cannot avoid rectangular pointer hits cleanly, switch the pointer handler to the SVG/path while keeping the button for accessibility.
- Atlas object URL cleanup must be correct to avoid leaking large image blobs during puzzle changes.

## Out of Scope for This Pass

- Deduplicated seams between connected pieces.
- Borders on solved preview images.
- Reworking drag, snap, CRDT state, sub-board layout, or minimap behavior beyond what the SVG renderer needs.
