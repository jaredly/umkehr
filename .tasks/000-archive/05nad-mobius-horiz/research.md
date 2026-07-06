# Research: Horizontal Mobius Boards For Landscape Uploads

## Task

In `examples/react-crdt/src/apps/jigsaw`, when a user uploads an image that is wider than it is tall and selects `mobius`, generate/use a horizontal Mobius strip instead of the current vertical Mobius strip.

## Current Behavior

Uploaded images are processed in `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`.

- `processJigsawImageFile(file, surface)` scales the upload down to `maxProcessedImageEdge` and keeps Mobius image dimensions even, but it does not choose an orientation.
- `initialJigsawArtifacts(...)` in `examples/react-crdt/src/apps/jigsaw/artifacts.ts` passes an uploaded image into board generation.
- `boardImageSizeForArtifact(image, surface)` is the key current behavior:
  - non-Mobius: `{width: image.width, height: image.height}`
  - Mobius: `{width: image.width, height: image.height / 2}`

The core generator then treats the provided `imageSize` as `surfaceSize`, and `sourceImageSizeForSurface(...)` doubles height for every Mobius board. So an uploaded Mobius image always becomes:

```ts
surfaceSize = {width: uploaded.width, height: uploaded.height / 2}
imageSize = {width: uploaded.width, height: uploaded.height}
```

That is a vertical Mobius cover: the visible strip wraps along `y`, with the paired/back side mirrored in `x`.

## Relevant Code

- `examples/react-crdt/src/apps/jigsaw/artifacts.ts:152`
  - `initialJigsawArtifacts` creates the board and image artifacts.
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts:172`
  - `boardImageSizeForArtifact` currently halves height for every uploaded Mobius image.
- `src/jigsaw/generate.ts:53`
  - rectangular generation doubles rows for Mobius and adds a top/bottom loop.
- `src/jigsaw/generate.ts:180`
  - `rectangularMobiusPairs` pairs top-half pieces with mirrored bottom-half pieces.
- `src/jigsaw/generate.ts:193`
  - Voronoi generation also creates a double-height Mobius cover.
- `src/jigsaw/generate.ts:325`
  - `sourceImageSizeForSurface` always doubles height for Mobius.
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts:1867`
  - `mobiusPairPosition` maps a paired piece with `x: imageSize.width - x` and a `y` offset.
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts:2004`
  - `canonicalMobiusPoint` clamps `x` and wraps `y` over `surfaceSize.height * 2`.
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts:2022`
  - `mobiusEquivalentDistance` computes odd-period equivalence by mirroring `x` and shifting `y`.
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts:2150`
  - `mobiusPieceCopiesForRender` renders copies by cycling in `y`.
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx:413`
  - surface panning locks Mobius `panX` to zero and wraps `panY`.
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx:868`
  - preview image tiles use vertical Mobius tiling.
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx:1668`
  - `drawMobiusWrappedImageRegion` chunks by `y` and reflects source `x`.
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx:1902`
  - drop coordinates clamp `x` and wrap `y`.
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx:1946`
  - `mobiusImageTiles` tiles by `panY`.

## What "Horizontal Mobius" Likely Means

For a landscape upload, keep the full uploaded image as the two-sided Mobius cover, but split it left/right instead of top/bottom:

```ts
surfaceSize = {width: uploaded.width / 2, height: uploaded.height}
imageSize = {width: uploaded.width, height: uploaded.height}
```

Runtime behavior then needs to invert the current vertical assumptions:

- wrap/cycle along `x` over `surfaceSize.width * 2`
- clamp `y` to `[0, surfaceSize.height]`
- odd periods mirror `y` instead of `x`
- paired positions should use `x + (pairedCenter.x - sourceCenter.x)` and `y: imageSize.height - sourcePosition.y`
- render/pan/preview should tile along `x`, not `y`

## Suggested Implementation Direction

Prefer a board-level Mobius orientation helper rather than special-casing only uploaded images in the UI.

One low-migration approach:

1. Infer orientation from dimensions:
   - vertical if `imageSize.height === surfaceSize.height * 2`
   - horizontal if `imageSize.width === surfaceSize.width * 2`
   - default to vertical for old/ambiguous boards
2. Update uploaded Mobius board sizing:
   - portrait/square: existing vertical behavior
   - landscape: pass `{width: image.width / 2, height: image.height}` as the Mobius surface size
3. Teach core generation to support horizontal Mobius geometry:
   - rectangular: double columns instead of rows, add left/right loop edges, and pair left-half pieces with mirrored right-half pieces
   - Voronoi: add a horizontal analogue of the current cover geometry, or generalize the vertical cover math by swapping axes
4. Teach runtime/render helpers to branch on orientation:
   - `mobiusPairPosition`
   - `canonicalMobiusPoint`
   - `mobiusEquivalentDistance`
   - `mobiusPieceCopiesForRender`
   - `draggedMobiusPairsOutsideSurface`
   - `pairedMobiusLogicalDropPosition`
   - `nearestEquivalentPairedMobiusPoint`
   - `mobiusImageTiles`
   - `drawMobiusWrappedImageRegion`
   - Mobius pan behavior in `panSurfaceBy`

This avoids changing artifact schemas if orientation can be inferred from `imageSize` and `surfaceSize`. An explicit `mobiusAxis: 'vertical' | 'horizontal'` field would be clearer, but it would require artifact normalization/load/fingerprint compatibility decisions.

## Tests To Add Or Update

- `src/jigsaw/index.test.ts`
  - rectangular horizontal Mobius generation for a custom landscape size, e.g. surface `{width: 320, height: 360}` producing image `{width: 640, height: 360}`
  - expected doubled columns/grid, reciprocal neighbors, loop neighbors, and pair map
  - Voronoi horizontal Mobius geometry with finite masks and reciprocal neighbors
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
  - uploaded landscape Mobius artifact uses `surfaceSize: {width: image.width / 2, height: image.height}`
  - uploaded portrait Mobius keeps current `surfaceSize: {width: image.width, height: image.height / 2}`
  - `mobiusPairPosition`, `canonicalMobiusPoint`, and `mobiusDistance` for horizontal boards
  - render-copy helper returns copies across `x` for horizontal boards
- Consider a focused UI or Playwright check if the app already has visual tests for jigsaw creation/uploads.

## Open Questions

- Should square uploads use vertical Mobius for backward consistency, or should they get a user-visible orientation choice?
    - let's do horizontal for square
- Should stock Mobius boards remain vertical, or should board orientation depend only on image aspect ratio regardless of uploaded/stock source?
    - sure
- Is inferred orientation acceptable, or should the artifact model store an explicit orientation field?
    - artifact model should be explicit
- Does horizontal Mobius need to support both rectangular and Voronoi immediately? The UI allows both board types today, so a complete fix should cover both.
    - yes
- Should `processJigsawImageFile` enforce even width for landscape Mobius uploads, while keeping even height for portrait Mobius uploads?
    - yes
- Existing serialized Mobius snapshots are vertical. If an explicit field is added, how should old snapshots be normalized without invalidating fingerprints?
    - it's fine
