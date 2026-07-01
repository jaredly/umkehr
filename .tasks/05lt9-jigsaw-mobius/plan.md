# Plan: Mobius Strip Jigsaw Board

## Decisions From Research

- Add `mobius` as a first-class jigsaw surface alongside `plane` and `torus`.
- Support both rectangular and Voronoi Mobius boards.
- Mobius source images are twice as tall as the visible board surface.
- Stock Mobius boards should preserve the normal visible board size and generate a 2x-height source image.
- Uploaded Mobius images should be cropped to even height when needed, then interpreted as front half + back half.
- No x wrapping and no x-scroll inside the Mobius surface.
- Y wrapping flips pieces horizontally and switches between front/back source bands.
- Neighbor metadata should include `flip: {x: boolean; y: boolean}` in addition to `offset`.
- Reflected copies are required for both rectangular and Voronoi Mobius seam generation. Rectangular seam partner selection is simple, but tabbed rectangular seam geometry still must be generated from reflected copies so tabs and sockets match.

## Phase 1: Extend Core Types And Surface Sizing

Files:

- `src/jigsaw/types.ts`
- `src/jigsaw/generate.ts`
- `src/jigsaw/index.ts`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`

Tasks:

- Extend `JigsawSurface` to `'plane' | 'torus' | 'mobius'`.
- Add visible board/surface size to the core board model, likely `surfaceSize: {width; height}`.
- Preserve existing behavior by treating `surfaceSize === imageSize` for plane and torus.
- For Mobius, use:
  - `imageSize = {width: surfaceWidth, height: surfaceHeight * 2}`
  - `surfaceSize = {width: surfaceWidth, height: surfaceHeight}`
- Update `surfaceForOptions()`, `surfaceForBoard()`, and `isJigsawSurface()`.
- Update artifact normalization to accept Mobius boards and preserve `surface: 'mobius'`.
- Keep old artifacts loadable by defaulting missing `surfaceSize` to `imageSize`.

Exit criteria:

- TypeScript understands `mobius`.
- Existing plane/torus tests still pass conceptually.
- Artifacts can round-trip a Mobius board with full source image size and visible surface size.

## Phase 2: Generalize Neighbor Metadata

Files:

- `src/jigsaw/types.ts`
- `src/jigsaw/generate.ts`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`

Tasks:

- Add optional `flip?: {x: boolean; y: boolean}` to `JigsawPiece.neighbors[]`.
- Normalize missing flips as `{x: false, y: false}` for old artifacts.
- Update reciprocal-neighbor expectations:
  - normal edges: reverse offset is negated, flip unchanged/false.
  - Mobius seam edges: reverse must carry the same reflection transform and a compatible offset in the opposite direction.
- Update layout helpers that currently assume neighbor relation is only a translation.
- Keep existing torus and plane paths working with no flip metadata.

Exit criteria:

- Existing neighbor consumers compile with optional/default flip handling.
- Tests can assert flip metadata on Mobius seam neighbors without breaking old boards.

## Phase 3: Rectangular Mobius Generation

Files:

- `src/jigsaw/generate.ts`
- `src/jigsaw/index.test.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`

Tasks:

- Generate rectangular board geometry in visible surface coordinates.
- Do not create left/right seam neighbors.
- Add top/bottom Mobius seam edges:
  - bottom row `col` connects to top row `cols - 1 - col`.
  - seam transform is horizontal reflection, `flip: {x: true, y: false}`.
- Build seam shared edges from reflected top-piece copies, not from simple translated copies.
- Ensure tab specs for seam edges use the reflected shared edge so tabs/sockets physically match after flipping.
- Ensure rectangular no-tabs boards still get correct rectangular masks and bounds.

Exit criteria:

- Rectangular Mobius has normal interior neighbors plus only reflected top/bottom seam neighbors.
- Tabbed rectangular Mobius seam pieces visually and geometrically match after a flip.
- Tests cover non-symmetric/tabbed seam geometry, not just grid partner selection.

## Phase 4: Voronoi Mobius Generation

Files:

- `src/jigsaw/generate.ts`
- `src/jigsaw/index.test.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`

Tasks:

- Extend periodic Voronoi generation to include Mobius reflected copies across y periods.
- Site copies for Mobius should include vertical period shifts where odd y periods reflect x.
- Shared-edge discovery should compare base polygons against reflected/translated neighbor copies.
- Edge keys must account for reflection parity so duplicates are removed correctly.
- Neighbor offsets and flip metadata must represent the shortest valid Mobius relation.
- Tab generation must use reflected shared edges for Mobius seam edges.

Exit criteria:

- Voronoi Mobius boards have valid finite polygons, masks, bounds, and reciprocal neighbors.
- Total visible mask area approximately covers `surfaceSize.width * surfaceSize.height`.
- At least some seam neighbors carry `flip.x === true`.

## Phase 5: Surface Coordinate Helpers

Files:

- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`

Tasks:

- Add Mobius equivalents for torus helpers:
  - visible surface size lookup.
  - canonical Mobius point.
  - nearest equivalent Mobius point.
  - Mobius render transform from logical point + pan.
  - Mobius distance/snap comparison.
  - Mobius piece copy generation.
- Canonicalize stored surface positions similarly to torus, but over the Mobius two-period cover:
  - `x` remains clamped/canonical in `[0, surfaceWidth]`.
  - `y` canonicalizes in `[0, surfaceHeight * 2)`.
- Use parity from y period to decide front/back and horizontal mirror.
- Update `positionsForComponent()` or introduce a transform-aware equivalent so components crossing Mobius seams receive correct piece positions and orientation.
- Update `snapCandidates()` flow to compare flipped seam expectations correctly.

Exit criteria:

- Pure geometry tests can map points across Mobius y wraps and recover expected parity/mirrored x.
- Snap candidates can form across the top/bottom Mobius seam.
- Connected components crossing the Mobius seam lay out coherently.

## Phase 6: Image Processing And Stock Source Generation

Files:

- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`

Tasks:

- Make upload processing aware of selected surface.
- For Mobius uploads:
  - crop processed image height to an even number if needed.
  - store full source image dimensions in the image artifact.
  - create board geometry with visible height `image.height / 2`.
- For Mobius stock boards:
  - generate a source canvas twice as tall as the visible surface.
  - use distinguishable front/back bands in the stock hue image so flipping is visible.
- Ensure `canvasFromImageDataUrl()` renders source image at full source dimensions.
- Ensure board generation receives visible dimensions while rendering receives full image dimensions.

Exit criteria:

- A 200x400 uploaded image yields a 200x200 visible Mobius surface.
- Odd-height uploads are cropped to an even height without corrupting the artifact.
- Stock Mobius has a visible back side after one y-period pan.

## Phase 7: React Rendering And Interaction

Files:

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawMinimap.tsx`
- `examples/react-crdt/src/style.css`

Tasks:

- Replace torus-specific branching with generalized surface branching where useful.
- Render Mobius surface viewport at `surfaceSize`, not full `imageSize`.
- Add Mobius preview rendering:
  - front band in even parity.
  - back band in odd parity.
  - horizontal mirror on odd parity.
- Update `PieceCanvas` to draw front/back source bands and mirrored image content for Mobius parity.
- Ensure masks and hit boxes remain aligned with mirrored visual pieces.
- Surface panning:
  - ignore x pan deltas inside the Mobius surface.
  - wrap y pan over the 2-period Mobius cover.
- Pointer mapping:
  - map screen pointer into Mobius logical coordinates.
  - account for current parity and x reflection.
  - keep drag continuity by choosing nearest equivalent logical point.
- Drops:
  - inside Mobius viewport store canonical Mobius surface coordinates.
  - outside store `outer: true` positions as torus does.
- Minimap:
  - draw visible surface bounds.
  - show y cut/front-back transition only, not x cut.
  - canonicalize surface piece positions for display.

Exit criteria:

- Pieces flip horizontally and switch to the back image after one visible-height y pan.
- Horizontal panning inside Mobius does nothing.
- Dragging pieces between outer and surface spaces behaves like torus, with Mobius coordinate mapping.
- Existing plane and torus UI behavior remains intact.

## Phase 8: Tests And Verification

Files:

- `src/jigsaw/index.test.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`

Tasks:

- Add core unit tests:
  - `isJigsawSurface('mobius')`.
  - Mobius stock/image size and visible surface size.
  - rectangular Mobius seam partner selection and flip metadata.
  - tabbed rectangular seam geometry uses reflected copies.
  - Voronoi Mobius reciprocal reflected seam neighbors.
  - artifact normalization and round-trip.
- Add gameplay geometry tests:
  - Mobius canonicalization/parity.
  - nearest-equivalent Mobius point.
  - Mobius render copies.
  - Mobius snap across seam.
  - transform-aware connected component layout.
- Add React/smoke tests:
  - create Mobius document from surface select.
  - verify Mobius viewport dimensions with a controlled uploaded image.
  - verify vertical pan flips/mirrors rendered pieces.
  - verify x pan is ignored.
  - verify a seam snap can happen across Mobius wrap.
- Run focused tests first, then broader React CRDT tests if feasible.

Suggested commands:

```sh
pnpm --dir examples/react-crdt exec vitest run src/apps/jigsaw/jigsaw.test.ts
pnpm --dir examples/react-crdt exec vitest run ../../src/jigsaw/index.test.ts
pnpm --dir examples/react-crdt exec playwright test tests/smoke/jigsaw-solo.spec.ts
```

Exit criteria:

- Focused unit tests pass.
- Smoke coverage confirms Mobius is usable in-browser.
- No regressions in existing torus test coverage.

## Implementation Risks

- Transform-aware connected components are the main gameplay risk. The current layout code assumes translation-only neighbor offsets.
- Voronoi Mobius reflected-copy generation is likely the highest algorithmic risk.
- Canvas mirroring can easily desync visual content from masks or pointer hit targets if done at the CSS layer. Prefer canvas-level drawing unless CSS stays clearly bounded to visual contents only.
- `imageSize` currently means both source size and board size in many places. Introducing `surfaceSize` requires careful updates to avoid half-height bugs.
- Existing serialized artifacts must remain loadable.

## Recommended Work Order

1. Add types, `surfaceSize`, and artifact compatibility.
2. Add neighbor flip metadata with old-board defaults.
3. Implement rectangular Mobius generation and tests.
4. Implement Voronoi Mobius generation and tests.
5. Add Mobius coordinate helpers and transform-aware layout/snap tests.
6. Update image processing and stock source generation.
7. Update React rendering/interactions/minimap.
8. Add smoke tests and run verification.
