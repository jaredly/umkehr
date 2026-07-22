# Tessellated jigsaw tile research

Date: 2026-07-21

## Summary

The installed packages provide the solver and editable edge paths needed for this feature, but they
do not directly produce an `@umkehr/jigsaw` board. The implementation needs a new tessellated
branch in the shared board-options model, a geometry adapter, culling after the layout transform,
and a host modal around `TesselationsStudio`.

“Clip to the puzzle area” means culling whole pieces, not geometrically clipping their paths. A
piece keeps its complete curved mask when any part of it intersects the board image; only pieces
fully outside the image bounds are removed. This avoids curve/polygon intersection work and
preserves the tessellation package's geometry exactly. Board generation still needs to reindex the
retained pieces and filter their neighbor graph after culling.

There are also two package API limitations to resolve or work around:

- `solveBoard` caps both board dimensions at 20.
- `TesselationsStudio` controls only red/blue path data. Its selected tile shape and rhombus angle
  are internal state and are neither accepted as props nor reported by `onChange`.

## Current architecture

The standalone app is only a shell. `examples/app-jigsaw-creator/src/main.tsx` owns controlled
`JigsawBoardOptions`, image width/height, and renders the shared `JigsawBoardCreator` from
`@umkehr/react-jigsaw-app`.

The shared flow is:

1. `packages/react-jigsaw-app/src/JigsawBoardCreator.tsx` edits options and calls
   `generateJigsawBoard` for every preview.
2. `packages/react-jigsaw-app/src/artifacts.ts:187-190` removes image-only fields, delegates to
   `@umkehr/jigsaw`, and wraps the resulting geometry as the persisted board artifact.
3. `packages/jigsaw/src/generate.ts:68-72` currently dispatches only `voronoi` and `monotile`.
4. The game consumes concrete `JigsawPiece` objects with a center, local bounds, local path mask,
   and neighbor offsets (`packages/jigsaw/src/types.ts:39-56`). It does not need to understand how
   a board was generated.

`JigsawBoardCreator` is not standalone-only. It is also rendered by document creation in
`packages/react-jigsaw-app/src/JigsawApp.tsx:331-335` and advanced multiplayer creation in
`examples/app-jigsaw-with-strangers/src/JigsawStrangersCreate.tsx:418-421`. Extending the shared
component exposes the new choices in those flows too. Conversely, implementing only in
`examples/app-jigsaw-creator` would not be enough: final artifacts are still regenerated through
the shared packages.

Adding another union member also affects normalization and type-based assumptions in at least:

- `packages/react-jigsaw-app/src/JigsawApp.tsx:394-448`
- `packages/react-jigsaw-app/src/artifacts.ts:213-241` and `:381-408`
- `packages/react-jigsaw-app/src/catalogImageProcessing.ts:70-78`
- `packages/react-jigsaw-app/src/jigsawImageProcessing.ts`
- `packages/jigsaw/src/jigsaw-board-svg.ts:79-145`
- multiplayer labels/settings in `examples/app-jigsaw-with-strangers/src/privateGame.ts:145-166`

The persisted board artifact already stores concrete geometry, so a new artifact version should
not be necessary unless generation metadata is intentionally added to the artifact. Downloaded
configuration and document-init parameters do need enough tessellation data to regenerate exactly.

## Package capabilities

### `tesselations` 0.1.0

The public API exports:

- `solveBoard({shape, width, height, seed, ...})`
- `piecesFromSolvedBoard(board, {redPathData, bluePathData, sideLength})`

Supported shapes are `hex`, `square`, and `rhombus`. Solving is deterministic for the same options,
seed, and package version. A solved piece already includes nearly all adapter inputs:

- a center in a shared coordinate system;
- local ordered line/cubic edge commands;
- tight local bounds;
- reciprocal neighbors with center-to-center offsets; and
- an `edgeId` shared by the two owners of an internal physical edge.

This maps closely to `JigsawPiece`. Conversion before culling is mostly renaming commands and
flattening each piece's ordered edges into one `mask`. The adapter should retain `edgeId` on each
converted segment because jigsaw SVG deduplication and component-border construction use it.

Important constraints:

- Dimensions must be positive integers and are currently capped at 20 in each direction.
- `sideLength` is the scale input. The host must derive it from `shapesAcross` and image size.
- The generated coordinate system starts around the first cell, not the puzzle's positive origin.
- The solver has no global layout origin or rotation option. Those are host-side transforms.
- `rhombusAngleDegrees` controls the rhombus's internal angle. It is distinct from rotating the
  entire tessellation over the puzzle.
- The solver is synchronous. Local measurements of 20x20 boards were small (roughly 1-16 ms for
  solving and 2-6 ms for geometry), but preview generation is synchronous on the React render path
  and still needs failure handling.
- Solver outcomes are discriminated (`solved`, `timeout`, `cancelled`, `unsatisfiable`, or
  `search-limit`); generation must not assume a board is always returned.

The packages do not include named Beetles, Snowflakes, or Leaves presets. The only documented path
examples are generic cubic red/blue paths. Preset path data and thumbnails therefore need to be
defined in this repository (or added upstream).

### `tesselations-studio` 0.1.0

The component is controlled as:

```ts
type TesselationsStudioPaths = {
    red: string;
    blue?: string;
};
```

`TesselationsStudio` accepts only `value`, `onChange`, and `className`. It includes its own shape
switcher, rhombus-angle control, tile previews, undo/redo, raw path dialog, and generated-board
preview. It does not provide Save/Cancel semantics for a host modal.

Integration consequences:

- The host modal should edit draft paths and commit them only from a host-level Apply button;
  closing/cancelling should discard the draft.
- Import `tesselations-studio/styles.css`. Its styles are rooted under `.tesselations-studio`, but
  the component has a minimum width of 320 px and an up-to-1180 px workspace, so the outer modal
  should be a large responsive dialog rather than the creator's narrow control column.
- The editor currently initializes to hex independently of the selected jigsaw tile type. Without
  an upstream API change, a user editing square/rhombus paths will initially see hex previews and
  can switch Studio to a different shape without that choice reaching the host.
- The clean API fix is upstream support for controlled `shape` and `rhombusAngleDegrees` (or at
  least initial values plus callbacks). DOM-driving or hiding Studio's shape controls would be
  brittle.

## Recommended option model

Model this as one new generation family, not three copies of the same fields:

```ts
type JigsawTessellatedBoardOptions = {
    type: 'tessellated';
    tileShape: 'hex' | 'square' | 'rhombus';
    imageSize: {width: number; height: number};
    margin: {width: number; color: string};
    shapesAcross: number;
    seed: string | number;
    initialPosition: {x: number; y: number};
    rotationDegrees: number;
    rhombusAngleDegrees: number;
    paths: {red: string; blue?: string};
    preset?: 'beetles' | 'snowflakes' | 'leaves' | 'custom';
};
```

The UI can still show three Board type options: Tesselated hex, Tesselated square, and Tesselated
rhombus. `switchJigsawBoardType` would map those values to `type: 'tessellated'` plus `tileShape`.
One union member keeps generation, validation, image handling, and switching logic centralized.

Do not put `tabs`, `tabOffset`, `jitterRatio`, `dropAreaRatio`, or
`suppressTabsBelowEdgeLengthRatio` on the tessellated option. Making them present-but-ignored would
produce misleading downloaded configs and allow generic UI paths to accidentally expose them.
This likely means splitting the current `JigsawCommonBoardOptions`, whose fields currently assume
tabs and small-piece behavior.

Persist actual normalized `paths`, even when a named preset is selected. A preset identifier alone
would change old configurations when preset definitions evolve. `preset` is optional display
metadata; geometry should depend on the saved paths.

## Recommended generation pipeline

1. Normalize shape, seed, image dimensions, path data, position, angles, and scale.
2. Derive a tile `sideLength` from `imageSize.width / shapesAcross` using the shape's horizontal
   center spacing rather than assuming every shape is one side-length wide.
3. Compute enough integer source rows/columns to cover the puzzle rectangle after inverse-rotating
   its corners around `initialPosition`. Include guard cells so all pieces that could intersect the
   image are generated even when their curved edges extend beyond their base tile.
4. Fail with a useful validation/preview error if the required source dimensions exceed the
   package's 20x20 cap. Silently clamping could leave uncovered puzzle regions.
5. Call `solveBoard` with the selected shape, dimensions, seed, and rhombus angle when applicable.
6. Call `piecesFromSolvedBoard` with the persisted paths and side length.
7. Apply the same global rotation and translation to centers, line endpoints, cubic control points,
   bounds, and neighbor offsets.
8. Cull a piece only when its transformed tight bounds are wholly outside the board-image
   rectangle. Keep every intersecting piece's complete center, local mask, and bounds unchanged.
   Reindex retained pieces, filter neighbors to retained pieces, and rewrite neighbor indices while
   preserving transformed offsets.
9. Return a plane `JigsawBoard` with `imageSize`/`surfaceSize`, square-ish packing grid, background
   color, and concrete pieces. Tessellated boards should not set torus/Mobius metadata.

`initialPosition` is easiest to make resolution-independent as normalized puzzle coordinates, like
the existing monotile origin (`0..1` for x/y). It should describe the transformed reference cell's
center or a clearly documented lattice origin. Rotation should be normalized modulo 360 for
generation but the UI may retain the user's equivalent input.

### Boundary culling details

Culling happens after path generation and the global rotation/translation. The transformed tight
bounds provide a cheap rejection test: retain a piece unless its right edge is left of zero, its
bottom edge is above zero, its left edge is right of `imageSize.width`, or its top edge is below
`imageSize.height`. Decide consistently whether a zero-area touch at the boundary counts as an
intersection; retaining it is simpler and avoids floating-point edge cases.

No path flattening or polygon clipping is needed. Boundary pieces may extend outside the board
image, and the SVG preview/download viewBox may consequently be larger than `imageSize` because
`packages/jigsaw/src/svg.ts:262-273` unions piece bounds with the image bounds. If the creator
preview should visually crop overflow, that can be a presentation-only clip; it must not alter the
stored piece mask.

Filtering a fully outside piece also requires removing neighbor entries that point to it and
rewriting surviving neighbor indices. Retained shared edges and `edgeId` values should otherwise
remain untouched.

## UI behavior

For a tessellated selection, retain the general controls that affect generation:

- image controls;
- Shapes across;
- Seed and randomize button;
- Initial X and Initial Y;
- Rotation angle;
- rhombus internal angle, only for rhombus;
- margin and margin color, subject to the puzzle-area decision below.

Hide surface, Voronoi shape, shapes down, jitter, drop-small-pieces, suppress-small-tabs, tabs, tab
offset, and monotile clip controls.

Render presets as a compact selection with a small geometry thumbnail for Beetles, Snowflakes, and
Leaves, followed by an Edit custom tile button. Selecting a preset should atomically replace the
stored path data and update the preview. Opening Studio should begin with the current preset/custom
paths; Apply writes the draft paths and marks the selection custom, while Cancel leaves settings
unchanged.

The preview's existing `try/catch` currently reduces every generation problem to “Preview
unavailable.” Solver dimension failures, invalid custom path data, timeouts, and generation
failures will be common enough to warrant a specific validation message near the preview.

## Tests

### `@umkehr/jigsaw`

- deterministic board output for each shape and seed;
- converted line/cubic commands, edge IDs, bounds, and reciprocal neighbors;
- initial-position and rotation transforms, including rotated neighbor offsets;
- boundary culling on all four sides and corners;
- boundary pieces retain their full curved masks and bounds even when they extend outside the
  image;
- pieces whose tight bounds do not intersect the image are removed;
- reindexing and neighbor filtering after culling;
- concave/custom paths remain unchanged for retained pieces;
- dimension-cap, solve-failure, and invalid-path errors.

### `@umkehr/react-jigsaw-app`

- defaults and normalization for downloaded/document-init options;
- board type switching preserves image/common tessellation fields without leaking tab/Voronoi
  fields;
- tessellated controls are present and irrelevant controls are absent;
- all presets change path data and preview geometry;
- Studio Apply commits draft paths and Cancel/close does not;
- titles, image processing, and artifact creation accept tessellated options.

### Playwright

Extend `examples/react-crdt-e2e/tests/standalone/jigsaw-creator.spec.ts` to select each tessellated
type, verify fully outside pieces are absent while intersecting boundary pieces remain, change
origin/rotation/seed, select a preset, and complete one custom Studio edit. Repeat the modal at the
existing 390 px mobile viewport to catch Studio/modal overflow.

If tessellated choices are intentionally shared, add one create-and-play smoke case for document
creation or jigsaw-with-strangers. That verifies the artifact path rather than only the standalone
preview.

## Open questions

1. Should the three tessellated choices appear everywhere the shared `JigsawBoardCreator` is used,
   including document creation and advanced multiplayer creation, or only in
   `examples/app-jigsaw-creator` for now?
    - yes everywhere
2. Can `tesselations-studio` be updated to accept/report controlled shape and
   `rhombusAngleDegrees`? If not, should the host tolerate Studio's independent preview shape, or
   should this task wrap/fork more of the Studio UI?
    - yes it can. if necessary, write up a task description in tesselations-task.md and I'll get it completed as a prereq
3. What exact path data defines Beetles, Snowflakes, and Leaves, and are all three presets available
   for all three tile shapes? Neither installed package ships these presets.
    - I'll make the presets myself; fill them with straight-line data for now
4. Does “rotation angle” mean rotation of the complete lattice over the puzzle, as assumed here?
   For rhombus tiles, what default should be used for the separate internal rhombus angle?
    - yes, and let's do 60º for the rhombus
5. What coordinate semantics should Initial position use: normalized puzzle x/y, pixels, or offsets
   in tile units? What lattice feature is placed there (first cell center, lattice origin, or board
   center)?
    - % of the w/h of the board
    - lattice origin
6. Is a hard maximum of 20 source rows/columns acceptable in the creator, or should the upstream
   solver cap be raised? Rotated, narrow, or highly offset layouts can need more guard cells than
   the visible piece count suggests.
    - I'll raise the upstream cap
7. Is the culling rectangle the content image only, or the image plus configured margin? If the
   former, should tessellated boards hide/force margin to zero?
    - image + margin
8. Should a piece whose bounds only touch the image boundary be retained? Recommended: yes, with
   inclusive intersection comparisons.
    - yes
9. Is the requested spelling in UI/config intentionally “tesselated” to match the package, or
    should user-facing labels use the standard “tessellated” spelling?
    - tessellated
