# Plan: Jigsaw Board Creator

## Scope Decisions

- Use a clean breaking generator/API change. Do not preserve `rectangular`, `hat`, `hex`, `grid`, or piece-count preset options.
- Use a required tagged union for normalized generator options.
- Use one shared `shapesAcross` density parameter for both monotile and Voronoi boards.
- `monotile` means the existing hat monotile implementation.
- Stock hue remains a valid image choice; it is just a generated image.
- Monotile origin is stored as fractions of width/height.
- Monotile seed affects tiling and tab orientation.
- `clipToBoard` clips monotile geometry, not just rendering.
- Voronoi supports all surfaces for all fundamental shapes and dropped-site configurations.
- Dropping small Voronoi pieces repeats until no remaining generated piece is below the threshold.
- Mobius area thresholds use visible surface area.
- Margin expands image dimensions. Margin is disabled for torus. For Mobius, margin adds only the horizontal bars needed for the visible surface orientation.
- Persist only generated board geometry/artifacts, not generation config metadata.

## Phase 1: Core Option Model

Update `src/jigsaw/types.ts` to replace the loose `JigsawBoardOptions` with a required tagged union:

```ts
type JigsawCommonBoardOptions = {
    type: 'monotile' | 'voronoi';
    tabs: boolean;
    seed: string | number;
    imageSize: {width: number; height: number};
    margin: {width: number; color: string};
    shapesAcross: number;
};

type JigsawMonotileBoardOptions = JigsawCommonBoardOptions & {
    type: 'monotile';
    monotileOrigin: {x: number; y: number};
    clipToBoard: boolean;
};

type JigsawVoronoiBoardOptions = JigsawCommonBoardOptions & {
    type: 'voronoi';
    fundamentalShape: 'square' | 'hex' | 'triangle';
    jitterRatio: number;
    dropAreaRatio: number;
    suppressTabsBelowEdgeLengthRatio: number;
} & (
    | {surface: 'plane'; mobiusOrientation: null}
    | {surface: 'torus'; mobiusOrientation: null}
    | {surface: 'mobius'; mobiusOrientation: JigsawMobiusOrientation}
);
```

Concrete tasks:

- Remove `JigsawPieceCount`, `JigsawGenerationType` values for `rectangular`/`hat`/`hex`, and grid-based generation from the public creator path.
- Update `generateJigsawBoard` to accept the new union directly.
- Add shared validation/default helpers near the app layer, not in the generator, so the core generator receives complete valid options.
- Keep existing low-level geometry types (`JigsawBoard`, `JigsawPiece`, masks, neighbors) unless implementation forces a shape change.

## Phase 2: Image And Margin Model

Implement image sizing rules before board geometry generation.

Concrete tasks:

- Treat stock hue as an image source with dimensions just like uploaded images.
- Create helper(s) that compute effective generation image dimensions from source image size, margin, surface, and Mobius orientation.
- For plane boards, margin expands both dimensions by `2 * margin.width`.
- For torus boards, disable margin in validation/defaulting and generate with no margin expansion.
- For Mobius boards, add only horizontal margin bars for the visible surface orientation. Ensure the unwrapped Mobius image dimensions and visible `surfaceSize` stay consistent.
- Update source-image rendering so expanded margins are actual image/canvas pixels, not only `backgroundColor` outside the image.
- Keep board artifacts geometry-only plus image artifacts as today; do not store generation metadata.

## Phase 3: Voronoi Generator

Replace the existing grid-centered Voronoi implementation with fundamental-shape site generation.

Concrete tasks:

- Add tilers that produce polygons and centroids for `square`, `hex`, and `triangle` over the visible surface bounds.
- Derive the shape edge length from `shapesAcross`, accounting for horizontal pitch versus literal edge length.
- Generate Voronoi sites from tile centroids.
- Apply deterministic jitter bounded by `jitterRatio * fundamentalEdgeLength`.
- Support plane, torus, and Mobius for all fundamental shapes.
- Compute Voronoi cells from current sites and surface topology.
- Drop sites whose generated cell area is below `dropAreaRatio * visibleSurfaceArea`.
- Repeat drop-and-recompute until stable.
- Rebuild shared edges and reciprocal neighbors after final cells are computed.
- Preserve zero-jitter behavior so square/hex/triangle cells map back to the regular tilings except at edges.

Risk to handle:

- Existing Voronoi clipping depends on square grid neighbor windows. Dropping sites and non-square tilings may require all-site clipping first, followed by spatial indexing only if preview/generation is too slow.

## Phase 4: Monotile Generator

Refactor the hat monotile generator to use explicit board-creator controls.

Concrete tasks:

- Change `buildHatPatch` to derive tile scale from `shapesAcross` instead of desired piece count.
- Interpret `monotileOrigin` as fractions of effective image width/height.
- Keep seed-driven tiling variation, including rotation/reflection/translation choices where applicable.
- Clip polygons to the board rectangle when `clipToBoard` is true.
- Recompute centers, bounds, shared edges, masks, and reciprocal neighbors from clipped geometry.
- Support margins through the expanded effective image dimensions.
- Keep plane-only monotile unless a later requirement adds surfaces for monotile; validate UI/core inputs accordingly.

## Phase 5: Tabs

Make tab generation configurable and shared by monotile/Voronoi.

Concrete tasks:

- Add a tab suppression option to tab-spec generation.
- Convert `suppressTabsBelowEdgeLengthRatio` into a pixel threshold from the derived fundamental edge length.
- For monotile boards, use the derived monotile width as the reference length.
- Keep deterministic tab orientation from `seed`.
- Preserve paired-tab mirroring for Mobius Voronoi boards.
- Ensure skipped tabs still leave clean straight shared edges and reciprocal neighbors.

## Phase 6: App Artifact Wrapper

Update `examples/react-crdt/src/apps/jigsaw/artifacts.ts` and app-facing model exports.

Concrete tasks:

- Replace piece-count/type wrapper APIs with the new required board options.
- Update `initialJigsawArtifacts` to accept the normalized union plus optional prepared image artifact.
- Compute defaults after image selection and surface/type choice in the app layer.
- Validate that torus rejects/disables margins.
- Validate `shapesAcross`, origin fractions, jitter/drop/tab ratios, seed, hex colors, and surface/orientation combinations.
- Update board titles to reflect monotile/Voronoi, surface, tabs, and image name.
- Update artifact normalization for any board schema changes caused by expanded margins or Mobius image sizing.

## Phase 7: Creation UI And Preview

Replace the basic jigsaw document-create fields with a richer board creator.

Concrete tasks:

- Move the inline `documentInit.renderFields` UI into a named React component so hooks can be used safely.
- Keep the creation flow image-first, with stock hue as the default generated image.
- After image choice, let users choose `monotile` or `voronoi`.
- Show surface controls only for Voronoi.
- Populate defaults once image/type/surface are known.
- Render controls:
  - `shapesAcross` slider/input
  - monotile origin `x/y` fractional inputs
  - fundamental shape selector for Voronoi
  - jitter/drop/tab-suppression sliders
  - tabs toggle
  - clip-to-board toggle for monotile
  - seed input
  - margin width and hex color, disabled for torus
- Generate an SVG preview from the same validated options used for document creation.
- Prefer a React `<svg>` preview rendering board paths with `svgPathForMask`; use `jigsawBoardToSvg` only if that keeps the implementation materially simpler.
- Debounce preview generation or lower preview density if dense boards feel slow.
- Update `examples/react-crdt/src/style.css` for the richer modal layout, preview panel, sliders, segmented controls, and responsive behavior.

## Phase 8: Tests And Docs

Update tests around the new API and behavior.

Core generator tests:

- Required tagged-union options generate finite geometry.
- `shapesAcross` changes monotile scale and Voronoi fundamental edge length.
- Zero-jitter square/hex/triangle Voronoi boards map back to regular tilings except at edges.
- Jitter is seed-deterministic and bounded.
- Small-cell dropping repeats until stable.
- Area threshold uses visible surface area for Mobius.
- Monotile origin fractions affect placement deterministically.
- Monotile clipping clips actual geometry.
- Margin expands image dimensions for plane/Mobius and is rejected for torus.
- Tabs are deterministic and suppressed under threshold.
- Reciprocal neighbors hold for all board families/surfaces.

App/UI tests:

- `documentInit.defaultParams`, validation, and prepare/create flow use the new option shape.
- Uploaded image dimensions feed default generation values.
- Stock hue creation works as an image choice.
- The modal shows only relevant controls for monotile/Voronoi and surface.
- Changing controls updates preview.
- Created artifacts match the previewed validated options.

Docs/CLI:

- Update `src/jigsaw/jigsaw-board-svg.ts` usage to the new required option union.
- Update `src/jigsaw/README.md` examples.
- Update any tests or fixtures that still construct old piece-count/grid/type options.

## Suggested Implementation Order

1. Land the type/API break and compile-error sweep.
2. Implement image/margin sizing helpers.
3. Implement Voronoi tilers and plane generation.
4. Extend Voronoi to torus/Mobius and iterative dropping.
5. Refactor monotile generation and clipping.
6. Add configurable tabs.
7. Update artifact wrapper and document-init validation/defaulting.
8. Build the creation UI and SVG preview.
9. Complete tests/docs and run the React example test suite.
