# Research: Jigsaw Board Creator

## Goal

Improve the jigsaw puzzle creation UI so users can choose an image, select a board family, tune board-generation parameters, and preview the generated piece outlines as SVG before creating the document.

The task is not only a form/UI change. Several requested controls are not represented in the core generator yet, so the reusable `src/jigsaw` API and tests need to move from piece-count presets toward explicit geometric parameters.

## Relevant Files

- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsawImageProcessing.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- `examples/react-crdt/src/lib/documentArchive/index.tsx`
- `examples/react-crdt/src/lib/crdtApp.ts`
- `examples/react-crdt/src/style.css`
- `src/jigsaw/types.ts`
- `src/jigsaw/generate.ts`
- `src/jigsaw/hat.ts`
- `src/jigsaw/svg.ts`
- `src/jigsaw/index.test.ts`
- `src/jigsaw/jigsaw-board-svg.ts`

Prior related research:

- `.tasks/000-archive/05jek-jigsaw-document-creation-options/research.md`
- `.tasks/000-archive/05jq8-jigsaw-image/research.md`

## Current State

The jigsaw app already has a required `documentInit` in `JigsawApp.tsx`. It currently renders creation fields for:

- piece count: `9`, `12`, `30`, `60`, `120`, `600`, `1000`
- board type: `rectangular`, `voronoi`, `hat`, `hex`
- surface: `plane`, `torus`, `mobius` for rectangular/Voronoi only
- tabs on/off
- optional image upload

The shared creation flow already supports async preparation. `AppDocumentInitializer.prepare` is used by the jigsaw app to process an uploaded `File` into a serializable image artifact before `initialArtifacts` runs. The runtime shells call `prepareDocumentInitParamsForApp`, then pass prepared params to `createInitialCrdtHistory` and `initialArtifactsForApp`.

Jigsaw board geometry is still an artifact, not CRDT state. `JigsawState` remains only positions and connections, so board-creator work should mostly affect initial artifacts and generated board geometry, not the collaborative document schema.

`examples/react-crdt/src/apps/jigsaw/artifacts.ts` wraps the core generator and stores:

- `board`: `JigsawBoardArtifact`
- optional `image`: `JigsawImageArtifact`

Uploaded images are resized in `jigsawImageProcessing.ts`, then `initialJigsawArtifacts` chooses board `imageSize` from the image artifact. For stock hue boards, `stockJigsawImageSize(pieceCount)` scales the old `720x540` default up for larger piece-count presets.

Gameplay rendering already handles:

- stock hue images
- uploaded `artifact:image`
- `board.backgroundColor`
- masks that extend outside the source image

`JigsawBoard.tsx` fills `backgroundColor` before drawing the image region, so a board whose pieces extend into a solid-color margin works with the current piece canvas path. A true image margin may still need source-canvas or board-model changes, depending on the intended semantics.

## Core Generator Today

`src/jigsaw/types.ts` exposes a narrow `JigsawBoardOptions`:

```ts
type JigsawBoardOptions = {
    type?: 'rectangular' | 'voronoi' | 'hat' | 'hex';
    surface?: 'plane' | 'torus' | 'mobius';
    mobiusOrientation?: 'vertical' | 'horizontal';
    tabs?: boolean;
    seed?: string | number;
    imageSize?: {width: number; height: number};
    grid?: {cols: number; rows: number};
};
```

Missing from this type:

- monotiles across the image width
- monotile initial tile location
- monotile clip-to-board
- fundamental shape for Voronoi
- fundamental shapes across the image width
- jitter ratio
- drop-small-area threshold
- tab suppression threshold
- solid color margin width/color

Generation is still piece-count/grid oriented:

- `generationInput` converts preset piece counts to grids via `gridForPieceCount`.
- rectangular boards use one rectangle per grid cell.
- current Voronoi boards use one site at each square grid-cell center, then apply a hard-coded jitter with magnitude `25%..50%` of cell width/height.
- current Voronoi has no zero-jitter path, no configurable jitter, and no non-square fundamental shape.
- `hex` is a separate polygon tiler, not implemented as Voronoi over hex-cell centroids.
- `hat` uses `buildHatPatch`, which derives tile scale from desired piece count and chooses random rotation/reflection/translation.
- tab size and suppression are hard-coded in `tabSpecsForSharedEdges`.

`src/jigsaw/svg.ts` can already create a board-outline SVG string via `jigsawBoardToSvg(board)`. That is suitable for a preview, although the React UI may want a component that renders board paths directly instead of injecting an SVG string.

## Generator Work Needed

### Shared Option Model

Add explicit board-creator options to the core package first, then let the React form validate and pass those options through. This should be a tagged union, not one broad options object with every field optional, so monotile-only and Voronoi-only settings cannot be accidentally combined.

The UI may start from defaults, but the normalized generator config should be fully populated after validation. In other words, the core creator-facing option types should make all generation parameters required. A separate loose/raw form state can remain useful while the user is picking an image or before defaults have been materialized.

A likely shape:

```ts
type JigsawGenerationType = 'monotile' | 'voronoi';
type JigsawVoronoiFundamentalShape = 'square' | 'hex' | 'triangle';

type JigsawCommonBoardOptions = {
    tabs: boolean;
    seed: string | number;
    imageSize: {width: number; height: number};
    margin: {width: number; color: string};
    shapesAcross: number;
};

type JigsawMonotileBoardOptions = JigsawCommonBoardOptions & {
    type: 'monotile';
    monotileOrigin: Coord;
    clipToBoard: boolean;
};

type JigsawVoronoiCommonOptions = JigsawCommonBoardOptions & {
    type: 'voronoi';
    fundamentalShape: JigsawVoronoiFundamentalShape;
    jitterRatio: number;
    dropAreaRatio: number;
    suppressTabsBelowEdgeLengthRatio: number;
};

type JigsawVoronoiBoardOptions = JigsawVoronoiCommonOptions & (
    | {surface: 'plane'; mobiusOrientation: null}
    | {surface: 'torus'; mobiusOrientation: null}
    | {surface: 'mobius'; mobiusOrientation: JigsawMobiusOrientation}
);

type JigsawBoardOptions =
    | JigsawMonotileBoardOptions
    | JigsawVoronoiBoardOptions;
```

This is a breaking generator/API change. Update the CLI, tests, app artifact wrapper, seed/private-game call sites, and examples to construct the new required union instead of carrying `rectangular`, `hat`, `hex`, `grid`, or piece-count preset options forward.

`shapesAcross` is the shared user-facing density control for both monotile and Voronoi boards: the number of base shapes that fit across the image width. The generator should derive pixel tile width or fundamental edge length internally. For square-like shapes this is `imageSize.width / shapesAcross`; for shapes whose horizontal pitch differs from the literal edge length, derive the horizontal pitch first and then convert to edge length. This is more intuitive than exposing `widthRatio` or `edgeLengthRatio`, which are just reciprocals of the count-across value for the square case.

### Voronoi Board Generation

The requested Voronoi model is:

1. Tile the board with the selected fundamental shape.
2. Use each tile centroid as a Voronoi site.
3. Derive the fundamental edge length from `shapesAcross`.
4. Jitter sites by a fraction of that fundamental edge length.
5. Compute Voronoi cells.
6. Drop sites whose cells are smaller than a threshold fraction of total image area.
7. Recompute Voronoi with the remaining sites.
8. Add optional tabs, suppressing tabs below the requested edge-length threshold.

The current Voronoi implementation assumes a complete square grid and uses `nearbyGridIndexes(..., 3)` for performance. Dropping sites and supporting triangle/hex centroids will make that grid-neighborhood assumption less reliable. Options:

- keep a structured site array with enough metadata to query nearby sites after drops
- use all-site clipping for simplicity, then optimize if dense-board previews are too slow
- add a small spatial index/k-nearest query for candidate clipping sites

For zero jitter, regular square/hex/triangle centroids should reproduce the source tiling except at board edges. Tests should compare areas and shared-edge topology against expected regular tilings.

Surfaces are the hardest part. Existing square-grid Voronoi has special torus and Mobius code. Extending that to hex/triangle sites and to dropped sites is more involved than plane generation. This should be called out as a scope decision.

### Monotile Generation

`buildHatPatch` currently accepts only:

```ts
{
    imageSize,
    desiredPieceCount,
    random,
}
```

It derives scale from desired piece count, grows substitution patches until useful, and randomly chooses rotation/reflection/translation. Requested monotile controls require refactoring this API to accept:

- `shapesAcross` density
- initial tile location
- clip-to-board behavior
- margin
- seed for tiling/crop/tab orientation

The current code filters tiles by tiny overlap with the board rectangle but keeps full polygons, so boundary pieces can extend beyond the image bounds. `clipToBoard: true` likely means clipping polygons to the board rectangle before shared edges and masks are calculated. That changes edge-piece shapes and should have dedicated tests.

### Tabs

`tabSpecsForSharedEdges` computes radius from edge length and nearby tab centers, then suppresses very small tabs with a hard-coded `minRadius`. The new option should make this explicit:

- calculate a threshold in pixels from `suppressTabsBelowEdgeLengthRatio * fundamentalEdgeLength`
- skip tab specs whose available radius or shared edge length is below that threshold
- keep Mobius paired-tab mirroring behavior intact

For monotile boards, use the derived monotile width as the threshold reference unless a separate reference length is introduced.

### Margin

The task requests a solid color margin around the image for both board families, plus `clip to board` for monotile only.

There are two plausible implementations:

1. Expand the source image canvas by `2 * marginWidth`, draw the uploaded/stock image into the middle, fill the border with `margin.color`, and generate board geometry against the expanded size.
2. Keep `imageSize` as the original image, let piece masks extend into margin coordinates outside the image, and rely on `board.backgroundColor` to fill non-image areas.

Option 1 is more literal and works with exported image artifacts, but changes processed image dimensions and Mobius orientation decisions. Option 2 is less invasive but the board model has no explicit image offset, so the preview and solved image would not naturally show "image inside margin" without extra metadata.

This needs a product/API decision before implementation.

## UI Work Needed

The existing creation modal can host richer fields through `documentInit.renderFields`, but the current form layout is a simple flex row. A preview and several sliders will need more structure in `examples/react-crdt/src/style.css`.

If the preview uses hooks, `renderFields` should return a named React component such as `<JigsawDocumentCreateFields />` instead of putting hook logic directly in the initializer callback. The current inline callback works for static controls, but a preview will likely need `useMemo`, maybe debouncing state, and local derived defaults.

Suggested UI state:

- image picker first, retaining stock hue as a fallback only if that is still desired
- type segmented/select: `monotile` or `voronoi`
- surface select only for Voronoi, unless surfaces are scoped down
- default generation params derived after image/type/surface are known
- sliders/inputs for `shapesAcross`, jitter, drop threshold, tab threshold, and margin
- toggles for tabs and clip-to-board
- text input for seed
- color input and numeric input for margin
- SVG preview generated from the same validated params used by `initialArtifacts`

Preview implementation choices:

- simple: call `generateJigsawBoard` in `useMemo`, call `jigsawBoardToSvg`, render with `dangerouslySetInnerHTML`
- more React-native: render an `<svg>` and `<path>` elements from `board.pieces`, using `svgPathForMask`

The React-native route avoids injecting markup and makes it easier to add preview overlays, but the string helper is already tested and fast to integrate.

Preview generation can be expensive for dense boards, especially if Voronoi switches away from grid-neighborhood clipping. Consider:

- debouncing slider updates
- disabling preview above a threshold until the user releases a slider
- using a lower preview edge density while preserving final generation settings

## Artifact and Persistence Notes

The board artifact currently stores generated geometry and title, not the generation parameters. That is enough for gameplay, import/export, and collaboration.

Potential additions:

- optional `generation` metadata on `JigsawBoardArtifact` for debugging/reproducibility
- title updates that reflect `monotile`, `Voronoi`, surface, tabs, and image name

Adding metadata should be optional unless a concrete consumer needs it. New persisted fields require artifact validator updates and tests.

No CRDT schema change appears necessary.

## Testing Targets

Core generator tests in `src/jigsaw/index.test.ts`:

- default creator options generate finite, reciprocal-neighbor boards
- square Voronoi with zero jitter matches rectangular tiling except edges
- hex Voronoi with zero jitter matches regular hex tiling
- triangle Voronoi with zero jitter creates triangular cells and reciprocal neighbors
- jitter is deterministic by seed and bounded by `jitterRatio * edgeLength`
- dropping small cells removes sites, then recomputes cells from remaining sites
- tabs are deterministic by seed and suppressed below the configured threshold
- `shapesAcross` affects monotile scale and Voronoi fundamental edge length
- monotile initial location affects crop/placement deterministically
- monotile `clipToBoard` changes boundary pieces as expected
- margin color/width affects board bounds/background/source behavior as designed
- torus/Mobius behavior is supported or explicitly rejected for unsupported shape/surface combinations

App/artifact tests in `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`:

- `documentInit.defaultParams` and `validate` cover the new parameter shape
- invalid `shapesAcross`/ratio/color/seed/surface combinations are rejected with useful messages
- `initialJigsawArtifacts` passes all options to the core generator
- image upload processing still determines dimensions before defaults are generated
- board titles and artifact normalization accept the new board schema

UI tests, if practical:

- creation modal shows only relevant controls for monotile vs Voronoi
- changing sliders updates preview
- preview renders path outlines for a generated board
- create button uses the same validated options shown in preview

CLI/docs tests:

- update `src/jigsaw/jigsaw-board-svg.ts` usage and parsing for new options
- update `src/jigsaw/README.md` examples if the public API changes

## Open Questions

1. Is `monotile` specifically the existing hat monotile implementation?
-  yes
2. Does "first pick the image" mean stock hue is no longer a valid default, or should stock hue remain available as the default image choice?
- stock hue is an image, just a generated one
3. What units should monotile initial tile location use: pixels in the processed image, fractions of width/height, or normalized board coordinates including margin?
- fractions of width/height
4. For monotile seed behavior, should the seed still choose rotation/reflection/translation, or should initial tile location fully determine placement and seed only affect tab orientation?
- seed should impact the tiling as well
5. Should `clip to board` clip monotile polygon geometry to the board rectangle, or only hide/draw pieces within the board while keeping full-piece masks for snapping?
- clip the geometry
6. Should Voronoi surfaces (`torus`, `mobius`) be supported for all fundamental shapes and dropped-site configurations, or initially only for square Voronoi?
- yes for all
7. Should dropped-small-piece detection run once, as written in the task, or repeat until no remaining cell is below the threshold after recomputation?
- repeat to coalesce
8. For area thresholds on Mobius boards, is "total image area" the unwrapped image area or the visible surface area?
- visible surface area
9. Should margin expand the actual source image artifact/canvas, or should it be modeled as board background outside the original image rectangle?
- it should increase the dimensions of the image
10. How should margin interact with Mobius orientation and processed upload dimensions?
- margin should only do horizontal bars for mobius, and be disabled for torus
11. What default values should be used for each type/surface after image selection?
- pick some, we can tweak
12. Should final created artifacts store generation config metadata for reproducibility, or only store generated geometry as today?
- only generated geometry
13. What performance target should the live preview meet for dense boards?
- idk
