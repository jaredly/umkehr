# Tessellated jigsaw implementation plan

Date: 2026-07-21

## Decisions carried into the plan

- Add Tessellated hex, Tessellated square, and Tessellated rhombus everywhere the shared
  `JigsawBoardCreator` is used.
- Represent them as one `type: 'tessellated'` options branch with a shape discriminator.
- Do not expose or persist tabs, tab offset, jitter, drop-small-pieces, or suppress-small-tabs for
  tessellated boards.
- Treat initial position as the lattice origin, stored as normalized x/y percentages of the complete
  board dimensions.
- Rotate the complete lattice over the board. This is separate from the rhombus internal angle,
  which defaults to 60 degrees.
- Cull only whole pieces whose transformed bounds are fully outside the image-plus-margin board.
  Keep complete masks for intersecting pieces, including pieces that only touch the boundary.
- Store normalized path data in options so downloaded configs reproduce geometry. Preset names are
  UI metadata, not the source of truth.
- Ship Beetles, Snowflakes, and Leaves entries with straight baseline paths initially; their final
  authored paths can replace those constants later.
- Continue using board artifact version 2 because persisted artifacts contain concrete piece
  geometry and their schema does not need to change.

## Phase 0: Upstream prerequisites (completed)

Version 0.2.0 of the correctly named packages is published, installed, and recorded in
`examples/app-jigsaw-creator/package.json` and `pnpm-lock.yaml`:

- `tessellations@0.2.0` replaces the old 20-per-axis solver cap with a configurable total-cell
  budget. `solveBoard` now accepts `maxCellCount`; the package default is 2,000 cells and its error
  reports the requested dimensions and active limit.
- `tessellations-studio@0.2.0` exports `TessellationsStudio` and controlled `shape`,
  `onShapeChange`, `rhombusAngleDegrees`, and `onRhombusAngleDegreesChange` props.
- `TileShape` is exported from both package roots.

No additional upstream work or package publication is required for the remaining phases.

## Phase 1: Add the core option model and preset data (completed)

### Package placement

1. Move/add the `tessellations` runtime dependency to `packages/jigsaw/package.json`, where concrete
   board generation belongs.
2. Move/add `tessellations-studio` to `packages/react-jigsaw-app/package.json`, where the shared
   creator UI lives.
3. Keep the standalone example dependent on the shared packages instead of importing either
   tessellation package directly once integration is complete.
4. Remove obsolete misspelled 0.1.0 package entries from `pnpm-workspace.yaml` while retaining the
   installed 0.2.0 minimum-release-age exclusions.

### Types and defaults

1. Update `packages/jigsaw/src/types.ts`:
   - add `JigsawTessellatedShape = 'hex' | 'square' | 'rhombus'`;
   - add `JigsawTessellationPaths` with required red and optional blue path data;
   - add `JigsawTessellatedBoardOptions`;
   - add the new member to `JigsawBoardOptions` and `JigsawGenerationType`;
   - refactor common option fields so tab-specific fields are only required by Voronoi/monotile.
2. Use the standard `tessellated` spelling in option tags, TypeScript names, and visible labels.
3. Store `initialPosition` as normalized `{x, y}` values. The UI may display them as percentages,
   but generation receives normalized values.
4. Add `defaultTessellatedJigsawBoardOptions(shape, imageSize?)` in
   `packages/react-jigsaw-app/src/artifacts.ts` with:
   - random/reproducible seed behavior consistent with Voronoi;
   - lattice origin centered at `{x: 0.5, y: 0.5}`;
   - global rotation `0`;
   - rhombus angle `60`;
   - margin behavior consistent with plane boards;
   - the straight-line Beetles preset as the initial path value.
5. Add a small preset module in `packages/react-jigsaw-app/src` containing Beetles, Snowflakes, and
   Leaves IDs, labels, and straight normalized path data. Keep path values immutable and copy them
   into options when selected.
6. Export the new types/defaults from `@umkehr/jigsaw` and `@umkehr/react-jigsaw-app`.

Completion criteria:

- TypeScript can represent all three shapes without ignored tab/Voronoi fields.
- Defaults serialize to complete reproducible JSON.
- Preset IDs can change later without changing geometry in an already saved config.

## Phase 2: Implement tessellated board generation (completed)

Create a focused generator module such as `packages/jigsaw/src/tessellated.ts` and dispatch to it
from `packages/jigsaw/src/generate.ts`.

### Normalize and size the source lattice

1. Validate image size, margin, shape, normalized initial position, rotation, rhombus angle, seed,
   paths, and `shapesAcross` with explicit errors.
2. Define the output board rectangle using the content image plus margin, matching existing plane
   board dimension semantics.
3. Derive `sideLength` from `shapesAcross` using the selected shape's actual horizontal lattice
   spacing.
4. Inverse-transform the output rectangle around the requested lattice origin to determine the
   needed source lattice coordinate range.
5. Add guard cells for path protrusions so every piece whose tight bounds can touch the output
   rectangle is generated.
6. Translate the finite solver grid so the requested lattice origin, not necessarily source cell
   zero, lands at `initialPosition * boardSize`.
7. Define and document a host-side maximum total source-cell budget. Pass it to `solveBoard` as
   `maxCellCount` rather than relying implicitly on the package's 2,000-cell default. Report a
   preview validation error for extreme aspect ratios/settings rather than freezing the UI or
   silently leaving gaps.

### Solve, convert, and transform

1. Call `solveBoard` with shape, derived integer dimensions, seed, and `rhombusAngleDegrees` only for
   rhombi.
2. Handle every non-solved status with a stable, user-readable generation error.
3. Call `piecesFromSolvedBoard` with `sideLength`, `redPathData`, and optional `bluePathData`.
4. Convert each ordered tessellation edge into the `JigsawPiece.mask` path format:
   - emit the first edge start as the mask's initial line point;
   - append line/cubic commands in edge order;
   - retain `edgeId` on commands belonging to physical tessellation edges.
5. Apply global rotation to local path endpoints/control points and neighbor offsets. Apply rotation
   plus translation to piece centers.
6. Recompute local tight bounds from the transformed mask rather than rotating the old axis-aligned
   bounds.

### Cull and reindex

1. Compare each transformed piece's global bounds with `[0, boardWidth] x [0, boardHeight]` using
   inclusive intersection semantics.
2. Remove only pieces wholly outside that rectangle. Do not crop or flatten retained masks.
3. Build an old-to-new index map, filter neighbor entries whose pieces were removed, and rewrite
   every retained neighbor index.
4. Preserve retained neighbor offsets and edge IDs; verify neighbor relationships remain reciprocal.
5. Return a plane `JigsawBoard` with content-plus-margin `imageSize`/`surfaceSize`, background color,
   square-ish packing grid, retained pieces, and no torus/Mobius fields.

### Core tests

Add focused tests in `packages/jigsaw/src` covering:

- deterministic output for all three shapes and repeated seeds;
- the 60-degree rhombus default;
- line/cubic conversion and stable shared edge IDs within a generated board;
- normalized lattice-origin translation and whole-lattice rotation;
- rotated mask bounds and neighbor offsets;
- all four culling edges and corners;
- retention of complete masks for partially outside and boundary-touching pieces;
- removal/reindexing of fully outside pieces and reciprocal neighbor filtering;
- margin inclusion in the culling rectangle;
- solver failure, invalid path, and resource-budget errors.

Completion criteria:

- Generated boards pass existing artifact normalization and are playable through the existing
  `JigsawBoard` contract without tessellation-specific game code.
- No retained mask is geometrically modified by boundary culling.
- Unit coverage demonstrates deterministic generation and a valid neighbor graph.

## Phase 3: Integrate the new option branch across shared consumers (completed)

1. Update `packages/react-jigsaw-app/src/artifacts.ts` to:
   - delegate tessellated options to core generation;
   - handle content image sizing/margins;
   - produce Tessellated hex/square/rhombus titles;
   - avoid reading `tabs`, Voronoi surface, or monotile-only fields from this branch.
2. Extend `normalizeJigsawBoardOptions` in `packages/react-jigsaw-app/src/JigsawApp.tsx` with strict
   validation for the new fields and normalized path object.
3. Audit and update branch assumptions in:
   - `catalogImageProcessing.ts`;
   - `jigsawImageProcessing.ts`;
   - `JigsawApp.tsx` document-init/image flows;
   - `packages/jigsaw/src/jigsaw-board-svg.ts` config validation and titles;
   - `examples/app-jigsaw-with-strangers` settings, titles, lobby metadata, and persistence helpers.
4. Preserve tessellation fields when changing image source or processed image dimensions.
5. Confirm config download includes shape, seed, normalized origin, global rotation, rhombus angle,
   path data, preset metadata, image size, and margin.
6. Do not bump the board artifact version unless concrete artifact fields change during
   implementation.

Completion criteria:

- Standalone, document, private multiplayer, public multiplayer, upload, stock, and catalog image
  flows accept the new union member without casts that erase its invariants.
- A downloaded tessellated config regenerates the same board with the same package version.

## Phase 4: Build the shared creator controls and Studio modal (completed)

### Board controls

1. Update `packages/react-jigsaw-app/src/JigsawBoardCreator.tsx` Board type options with:
   - Tessellated hex;
   - Tessellated square;
   - Tessellated rhombus.
2. Extend board-type switching so image size, seed, margin, and compatible tessellation fields are
   preserved when moving among tessellated shapes; use defaults when entering from Voronoi or
   monotile.
3. For tessellated options, render only:
   - image controls;
   - Shapes across;
   - Initial X and Initial Y percentage controls;
   - Rotation angle;
   - rhombus internal angle for rhombus only;
   - Seed/randomize;
   - margin and margin color;
   - preset/custom controls.
4. Hide surface, Voronoi fundamental shape, shapes down, jitter, drop-small-pieces,
   suppress-small-tabs, tabs, tab offset, and monotile clipping controls.
5. Replace the preview's generic catch-only fallback with a useful generation error while keeping
   previously valid settings editable.

### Presets and custom editor

1. Render Beetles, Snowflakes, and Leaves as a compact preset selector with generated path
   thumbnails; the initial straight-line paths may look identical until replaced.
2. Selecting a preset copies its current path data into options and immediately regenerates the
   preview.
3. Add an Edit custom tile command that opens an accessible, responsive host `<dialog>` containing
   `TessellationsStudio`.
4. Import `tessellations-studio/styles.css` through the shared package stylesheet/build.
5. Pass controlled shape and rhombus angle from the current board options to Studio. If Studio
   allows shape/angle changes, reflect them in the modal draft and commit them with the paths.
6. Keep modal edits in draft state. Apply commits normalized paths and marks the preset `custom`;
   Cancel, Escape, backdrop close, and the close button discard the draft.
7. Restore focus to the opening command, label the dialog, prevent background interaction, and
   keep all content within desktop and 390 px mobile viewports.
8. If visual cropping is desired in the creator preview, clip only the preview presentation to the
   image-plus-margin rectangle. Leave generated piece masks and downloadable board geometry intact.

### Component tests

Extend `JigsawBoardCreator.test.tsx` to cover:

- selecting each tessellated board type;
- correct control visibility and absence of tab/Voronoi controls;
- percentage origin, global rotation, rhombus angle, seed, and margin updates;
- field preservation while switching shapes/types;
- preset path replacement and preview changes;
- Studio controlled shape/angle;
- Apply versus every cancel/close path;
- useful solver/path/resource errors;
- disabled-state behavior for all new controls.

Completion criteria:

- The same shared creator experience works in all three host flows.
- Modal edits are transactional and keyboard accessible.
- The creator remains usable without horizontal overflow on mobile.

## Phase 5: End-to-end verification and cleanup (completed)

1. Extend `examples/react-crdt-e2e/tests/standalone/jigsaw-creator.spec.ts` to:
   - select and preview all three shapes;
   - modify origin, rotation, seed, margin, and rhombus angle;
   - select a preset;
   - apply and cancel Studio edits;
   - verify fully outside pieces are absent and boundary pieces remain whole;
   - download and inspect a reproducible config;
   - repeat critical controls/modal assertions at 390 px.
2. Add a create-and-play smoke test through shared document creation.
3. Add a create-and-play/persist smoke test through jigsaw-with-strangers so lobby titles,
   artifact creation, and reload/resume paths exercise tessellated options.
4. Run focused package tests, typechecks, and builds for:
   - `@umkehr/jigsaw`;
   - `@umkehr/react-jigsaw-app`;
   - `@umkehr/app-jigsaw-creator`;
   - `@umkehr/app-jigsaw-with-strangers`;
   - the relevant Playwright project.
5. Start the standalone creator dev server and verify desktop/mobile screenshots, modal layout,
   preview framing, visible piece geometry, and lack of UI overlap.
6. Remove obsolete direct dependencies/imports from the standalone app and update README/config
   examples if the public JSON shape is documented.

Final completion criteria:

- All three tessellated board types generate deterministic, playable boards in every shared flow.
- Presets and custom Studio paths survive config download and game artifact creation.
- Boundary culling removes only fully outside pieces.
- Focused unit/component/E2E tests, typechecks, and builds pass.
