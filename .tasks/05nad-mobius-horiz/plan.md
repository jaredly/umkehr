# Plan: Horizontal Mobius Boards For Landscape And Square Images

## Decisions From Research

- Landscape and square images should use a horizontal Mobius strip.
- Portrait images should use the existing vertical Mobius strip.
- Stock Mobius boards should also choose orientation from aspect ratio.
- The artifact model should store Mobius orientation explicitly.
- Both rectangular and Voronoi boards need horizontal Mobius support.
- Image processing should enforce an even width for horizontal Mobius uploads and an even height for vertical Mobius uploads.
- Existing serialized Mobius snapshots can be normalized as vertical; fingerprint changes for old snapshots are acceptable.

## Phase 1: Add Mobius Orientation To The Data Model

Add a new explicit orientation field to the core jigsaw model, probably:

```ts
type JigsawMobiusOrientation = 'vertical' | 'horizontal';
```

Update:

- `src/jigsaw/types.ts`
  - add/export `JigsawMobiusOrientation`
  - add optional `mobiusOrientation?: JigsawMobiusOrientation` to `JigsawBoard`
  - add optional `mobiusOrientation?: JigsawMobiusOrientation` to `JigsawBoardOptions`
- `src/jigsaw/index.ts`
  - export the new type
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
  - re-export the type if needed by the app
  - validate and normalize `mobiusOrientation` in `normalizeJigsawBoardArtifact`
  - default missing Mobius orientation to `'vertical'` for old snapshots
  - omit orientation on non-Mobius boards or normalize it away

Add helper functions near generation or shared jigsaw utilities:

- `isJigsawMobiusOrientation(input)`
- `mobiusOrientationForOptions(options, surfaceSize)` or equivalent
- `mobiusOrientationForBoard(board)`, defaulting to `'vertical'` for old/ambiguous Mobius boards

## Phase 2: Choose Orientation During Document Creation

Update the upload and artifact initialization path.

- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
  - derive intended Mobius orientation from image dimensions when processing an upload:
    - `width >= height` -> `'horizontal'`
    - `width < height` -> `'vertical'`
  - enforce even processed width for horizontal Mobius
  - enforce even processed height for vertical Mobius
  - keep non-Mobius image processing unchanged
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
  - update `JigsawBoardOptions` to accept/pass `mobiusOrientation`
  - update `initialJigsawArtifacts` so uploaded images set `mobiusOrientation`
  - update `boardImageSizeForArtifact`:
    - horizontal Mobius: `{width: image.width / 2, height: image.height}`
    - vertical Mobius: `{width: image.width, height: image.height / 2}`
    - non-Mobius: full image size

For stock boards, choose orientation from the configured/generated image aspect ratio. With the current stock default `720x540`, stock Mobius should become horizontal because `width >= height`.

## Phase 3: Support Horizontal Mobius In Core Generation

Update `src/jigsaw/generate.ts` so Mobius generation branches by orientation.

Rectangular generation:

- Vertical: preserve current behavior.
- Horizontal:
  - use `imageSize = {width: surfaceSize.width * 2, height: surfaceSize.height}`
  - double columns instead of rows
  - create a concrete grid `{cols: grid.cols * 2, rows: grid.rows}`
  - add left/right loop shared edges with the Mobius twist
  - pair left-half pieces with mirrored right-half pieces
  - keep tab generation and reciprocal neighbors valid

Voronoi generation:

- Vertical: preserve current behavior.
- Horizontal:
  - either generalize the current Mobius Voronoi cover by axis, or implement a horizontal counterpart
  - base sites should occupy the visible left half
  - paired sites/polygons should occupy the mirrored right half
  - periodic cover/search should wrap in `x`, with odd periods reflected in `y`
  - shared edges should include the left/right boundary loop and internal mirrored geometry
  - `mirrorMobiusPieces` or its replacement should mirror masks correctly for the horizontal axis

Update SVG generation/tests only if they assume Mobius always exports double-height SVGs.

## Phase 4: Update Runtime Geometry And Snapping

Update Mobius math in `examples/react-crdt/src/apps/jigsaw/jigsaw.ts` to branch on `board.mobiusOrientation`.

Functions to update:

- `mobiusPairPosition`
  - vertical: current `x` reflection and `y` offset
  - horizontal: `x` offset and `y` reflection
- `canonicalMobiusPoint`
  - vertical: clamp `x`, wrap `y`
  - horizontal: wrap `x`, clamp `y`
- `mobiusEquivalentDistance`
  - vertical: current even/odd `y` periods with `x` reflection
  - horizontal: even/odd `x` periods with `y` reflection
- `mobiusEquivalentPoint`
  - vertical: current behavior
  - horizontal: shift by width periods and reflect `y` on odd periods
- `mobiusPieceCopiesForRender`
  - vertical: current `panY` cycle
  - horizontal: cycle by `panX`
- `draggedMobiusPairsOutsideSurface`
  - use orientation-specific viewport containment checks
- `horizontallyLockedMobiusLoopPositions`
  - keep for vertical loop locking, but add/rename a horizontal equivalent if full-loop correction is needed along `y`
- Any helper names that become misleading should be renamed only when it improves clarity and does not create churn.

## Phase 5: Update React Rendering And Pointer Handling

Update `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx` to make Mobius rendering orientation-aware.

- Surface panning:
  - vertical: lock `panX`, wrap `panY`
  - horizontal: wrap `panX`, lock `panY`
- Pointer/drop conversion:
  - vertical: current clamp-`x`, wrap-`y`
  - horizontal: wrap-`x`, clamp-`y`
- Nearest equivalent point:
  - vertical: current `y` period
  - horizontal: `x` period
- Preview image tiling:
  - vertical: current `mobiusImageTiles`
  - horizontal: tile by `x`
- Wrapped image drawing:
  - vertical: current chunk-by-`y`, reflect source `x`
  - horizontal: chunk-by-`x`, reflect source `y`
- Piece copies:
  - pass `panX`/orientation to the copy helper instead of assuming `panY`
- Minimap:
  - confirm surface positions canonicalize correctly for horizontal Mobius
  - update if it assumes Mobius wrapping only affects `y`

Keep the visual dimensions of the visible surface equal to `surfaceSize`; for horizontal Mobius that means a wider-than-tall visible strip if the source image is landscape/square.

## Phase 6: Tests

Core generation tests in `src/jigsaw/index.test.ts`:

- Existing vertical Mobius tests still pass when orientation is explicitly vertical.
- Stock/default Mobius with default `720x540` chooses horizontal if the implementation applies aspect-ratio defaults there.
- Rectangular horizontal Mobius:
  - `surfaceSize` and `imageSize` reflect double width
  - grid doubles columns
  - piece count doubles
  - pair map is reciprocal and mirrors top/bottom across the right half
  - left/right loop neighbors exist
  - finite masks, bounds, and reciprocal neighbors
- Tabbed rectangular horizontal Mobius masks mirror correctly.
- Voronoi horizontal Mobius:
  - double-width image
  - finite masks
  - reciprocal neighbors
  - total mask area roughly covers full source image
  - paired masks mirror correctly.

App/model tests in `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`:

- Uploaded landscape Mobius artifact sets `mobiusOrientation: 'horizontal'`.
- Uploaded square Mobius artifact sets `mobiusOrientation: 'horizontal'`.
- Uploaded portrait Mobius artifact sets `mobiusOrientation: 'vertical'`.
- Old Mobius board artifacts without `mobiusOrientation` normalize to vertical.
- Non-Mobius boards do not require or persist Mobius orientation.
- Horizontal `mobiusPairPosition`.
- Horizontal `canonicalMobiusPoint`.
- Horizontal `mobiusDistance`/equivalent distance.
- Horizontal render-copy helper cycles across `x`.
- Horizontal drag/drop projection and snapping across the Mobius loop.

UI/visual verification:

- Run the existing jigsaw test suite.
- If practical, add or run a browser smoke test for creating a square/landscape uploaded Mobius puzzle and checking the Mobius viewport dimensions and preview tiling.

## Phase 7: Compatibility And Cleanup

- Update any test snapshots or fixture expectations that assume stock Mobius is vertical.
- Decide whether existing checked-in testdata Mobius snapshots should remain as vertical legacy fixtures or be regenerated with explicit `mobiusOrientation: 'vertical'`.
- Update comments/help text only if there is already local text that describes Mobius as vertical.
- Avoid unrelated refactors while touching Mobius math; the current code has many tightly-coupled geometry paths, so small orientation helpers are preferable to broad rewrites.

## Verification Commands

Run targeted tests first:

```sh
npm exec vitest -- run src/jigsaw/index.test.ts examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
```

Then run the broader relevant suite if time allows:

```sh
npm exec vitest -- run
```
