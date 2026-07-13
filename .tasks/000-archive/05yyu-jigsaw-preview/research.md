# Research: Jigsaw Preset SVG Preview Dimensions

## Task

`examples/react-crdt`: the jigsaw SVG preview does not adjust its dimensions to map to the selected preset file. It should.

## Current Preview Path

- `examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.tsx` is the shared board setup UI used by the local jigsaw document creator and the jigsaw-strangers create form.
- `JigsawBoardCreator` builds the preview from the `JigsawBoardOptions` it receives:
  - `generateJigsawBoard(value)`
  - `jigsawBoardToSvg(board, {layers: 'pieces', ...})`
  - the returned SVG is rendered into `.documentJigsawPreview`
- The SVG exporter writes `viewBox`, `width`, and `height` from `board.imageSize`, expanded only if piece geometry protrudes outside those image bounds.
- CSS is not the root cause. `.documentJigsawPreview svg` uses `width: 100%`, `height: auto`, and `max-height: 280px`, so a changed SVG `viewBox`/intrinsic size should render with the new aspect ratio.

Relevant lines:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.tsx:23` generates the preview from `value`.
- `examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.tsx:265` renders the generated SVG.
- `src/jigsaw/svg.ts:32` writes SVG `viewBox`, `width`, and `height`.
- `src/jigsaw/svg.ts:232` starts SVG bounds from `board.imageSize`.
- `examples/react-crdt/src/style.css:1540` keeps the SVG responsive.

## Catalog Dimension Data

- Catalog entries have thumbnail, original, and variant dimensions in `examples/react-crdt/src/apps/jigsaw/catalogImages.ts`.
- `examples/react-crdt/src/apps/jigsaw/catalogImageProcessing.ts:46` provides `catalogImageSizeForBoardOptions(image, options)`.
- That helper chooses the catalog variant for the current board target resolution and returns the processed image size for the board surface.
- Therefore the intended preview resize mechanism is to update `JigsawBoardOptions.imageSize` when the selected preset changes.

## Likely Bug Location

The local jigsaw document creator already updates `imageSize` for explicit catalog selection:

- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx:280` resolves the selected catalog image.
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx:290` sets `imageSize: catalogImageSizeForBoardOptions(image, value)`.
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx:311` wires the preset picker to that updater.

The jigsaw-strangers creator does not do the same:

- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx:36` stores board options in `settings`.
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx:38` stores `catalogImageId` separately.
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx:263` changes image mode without applying preset dimensions.
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx:278` only calls `setCatalogImageId(nextId)` when a preset is picked.
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx:188` processes the selected catalog image only on submit, so the preview has already been rendered with stale/default dimensions.

This matches the reported behavior: in jigsaw-strangers, choosing a preset changes the selected title/thumbnail but leaves the board preview using the prior `settings.imageSize`, usually the default `720x540`.

## Recommended Fix Shape

Add a catalog selection helper in `JigsawStrangersCreate` that mirrors the local jigsaw document creator:

1. Resolve the selected image with `findPuzzleCatalogImage(nextId) ?? puzzleCatalogImages[0]`.
2. Store the selected id.
3. Update `settings.imageName` to the preset title.
4. Update `settings.imageSize` with `catalogImageSizeForBoardOptions(image, currentSettings)`.
5. Clear form errors.

Use that helper in two places:

- When the image source changes to explicit `catalog`, so the initially selected preset immediately resizes the preview.
- When `JigsawPresetImagePicker` changes the selected preset.

To avoid duplicating this behavior again, consider extracting a shared helper from the local jigsaw creator, for example:

```ts
function boardOptionsForCatalogImage(image: PuzzleCatalogImage, options: JigsawBoardOptions): JigsawBoardOptions {
    return {
        ...options,
        imageName: image.title,
        imageSize: catalogImageSizeForBoardOptions(image, options),
    };
}
```

Then both `JigsawApp` and `JigsawStrangersCreate` can use the same mapping.

## Test Coverage

Existing tests cover adjacent behavior but not this bug:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.test.tsx:29` checks that a preview SVG renders.
- `examples/react-crdt/src/apps/jigsaw/JigsawPresetImagePicker.test.tsx:59` checks that the picker emits the chosen id.
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx:595` checks that public create can choose a preset, but it does not assert preview dimensions.

Recommended regression tests:

- Add a `JigsawStrangersApp.test.tsx` test that opens public create, switches to `catalog`, chooses a preset whose `catalogImageSizeForBoardOptions(...)` differs from the default `720x540`, and asserts the preview SVG `viewBox` or intrinsic `width`/`height` changes.
- Add a small `JigsawBoardCreator.test.tsx` assertion that rerendering with a different `imageSize` changes the SVG dimensions. This does not prove preset wiring, but it documents the preview contract.
- If a shared catalog helper is added, unit test it with at least one landscape and one portrait catalog image.

## Open Questions

- Does the requested behavior apply only to explicit `catalog` selection, or should `random-catalog` pick/store a concrete random preset before submit so its preview can also match a real file?
    - yeah let's have it pick one (but not show it) and use those dimensions
- When the user switches away from a catalog/upload image to stock colors, should the preview reset to the default board size or preserve the most recent image aspect ratio? Current local jigsaw behavior appears to preserve it.
    - yeah it should update the preview to match the board that will actually be created
- While a catalog image is selected, should later board setting changes recompute catalog dimensions immediately? Variant choice can depend on estimated piece count and surface.
    - yeah
- Should margin handling be verified or unified? Catalog preview sizing uses `catalogImageSizeForBoardOptions`, while final artifact setup goes through the processed image artifact path.
    - sure
- For Mobius boards, should preset selection update `mobiusOrientation` based on the selected image aspect ratio, matching final artifact setup, or should the preview continue to respect the currently selected Mobius axis?
    - yeah
