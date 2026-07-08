# Implementation Log: Jigsaw Board Creator

## Phase 1: Core Option Model

- Started by inspecting `src/jigsaw/types.ts`, `src/jigsaw/generate.ts`, `src/jigsaw/hat.ts`, and the jigsaw app wrapper.
- Issue: the old `generateJigsawBoard(pieceCount, options?)` API is used widely by tests and app helpers. This is expected because the plan is a clean breaking API change. I will use compile/test failures as the call-site checklist rather than preserving compatibility overloads.
- Issue: triangular tiles cannot generally be recovered as the Voronoi cells of their own centroids, unlike squares and regular hexagons. Workaround: for zero-jitter/no-drop triangle boards, use the regular triangle polygons directly so the preview/board matches the selected fundamental shape. Jittered or dropped triangle boards still use Voronoi cells generated from triangle centroids.
- Replaced `JigsawBoardOptions` with a required tagged union for `monotile` and `voronoi`, including shared `shapesAcross`, `tabs`, `seed`, `imageSize`, and `margin` fields.
- Removed the old piece-count overload path from the core generator.
- Added `shapesAcross` source tiling helpers for square, hex, and triangle fundamental shapes, plus all-site Voronoi generation for jitter/drop behavior.
- Updated the hat monotile patch builder to size from `shapesAcross` and use `monotileOrigin` for deterministic placement.

## Phase 2: Image and Margin Handling

- Updated core generation so `imageSize` represents the selected image content size and `margin` expands the generated board dimensions.
- Torus boards ignore margin as specified. Mobius boards apply only horizontal bars; vertical Mobius image processing splits the source into the two visible bands before inserting the bars.
- The generator now sets `backgroundColor` to the normalized margin color when a margin is present.
- Verification: `npm run typecheck` passes for the root package after the core generator and SVG CLI updates.

## Phase 3: Voronoi and Monotile Generation

- Voronoi generation now uses `fundamentalShape`, `shapesAcross`, jitter, drop-area threshold, tab suppression, seed, surface, and margin from the required tagged union.
- Square, hex, and triangle point sets are generated from fundamental shape tilings. Zero-jitter/no-drop plane boards use the exact tiled polygons for regular-looking square/hex/triangle boards.
- Dropping small Voronoi pieces is implemented by dropping the source sites and recomputing Voronoi until stable or a safety cap is reached.
- Monotile generation now uses the existing hat monotile implementation behind `type: "monotile"`, with `shapesAcross`, `monotileOrigin`, `clipToBoard`, tabs, seed, and margin.
- Tab suppression is wired through tab generation using the requested edge-length ratio.

## Phase 4: App Wrapper and Creator UI

- Reworked the app artifact wrapper so the main creation path accepts the new `JigsawBoardOptions` union.
- Workaround: retained an app-local piece-count shim for unrelated jigsaw-strangers and older test call sites. The core `src/jigsaw` API does not retain the old overloads or old piece-count exports.
- Updated uploaded-image processing so selected margin color is embedded into the generated image artifact for plane/monotile boards and supported Mobius layouts; torus continues to ignore margin.
- Replaced the jigsaw document creation form with a board creator that starts with image selection, then exposes type/surface/shape controls, sliders, toggles, seed, margin, and color controls.
- Added an SVG outline preview generated from the current settings.

## Verification

- `npm run typecheck`
- `npm exec tsc -- -p examples/react-crdt/tsconfig.json --noEmit`
- Bun smoke check for one Voronoi and one monotile board using the new required options.
- Started the React dev server at `http://127.0.0.1:5174/`.
- `curl -I http://127.0.0.1:5174/` returned `200 OK`.

## Follow-up Fixes

- Scaled the Voronoi drop-area threshold by `shapesAcross * shapesAcross` before comparing piece areas, so the same slider value behaves consistently as board density changes.
- Changed tab suppression so each candidate edge/pair still consumes its tab-orientation random draw even when the tab is suppressed.
- Re-ran `npm run typecheck`, `npm exec tsc -- -p examples/react-crdt/tsconfig.json --noEmit`, and the Bun smoke generation check.
- Added the generated piece count beneath the board preview, using the same generated board object as the preview SVG.

## Shared Creator Reuse

- Extracted the board settings controls, SVG preview, and generated piece-count display into `examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.tsx`.
- Updated the normal jigsaw document initializer to use the shared creator while keeping its upload/prepare/validation flow.
- Updated `jigsaw-strangers.html` creation to use the shared creator with its existing upload/catalog/random image-source controls slotted into the form.
- Changed jigsaw-strangers session settings to carry `JigsawBoardOptions` and `imageArtifact`, then derive public-lobby metadata from the generated board.
- Updated public lobby metadata validation to accept any positive generated piece count instead of only old presets.
- Verification: `npm run typecheck`, `npm exec tsc -- -p examples/react-crdt/tsconfig.json --noEmit`, `bun run typecheck` and `bun run test` in `examples/jigsaw-strangers-lobby`, and `curl -I http://127.0.0.1:5174/`.
