# Plan: Jigsaw Preset SVG Preview Dimensions

## Decisions

- The SVG preview should always reflect the board that will actually be created.
- Explicit `catalog` selection should immediately update preview dimensions from the selected preset file.
- `random-catalog` should choose a concrete catalog image internally, use that image for preview dimensions, and use the same image when creating the game. The selected random image should not be shown to the user.
- Switching to `stock` should explicitly update the board options to the stock board dimensions that will be submitted, instead of inheriting stale catalog/upload dimensions by accident.
- While a catalog-backed image source is active, later board setting changes should recompute preset-derived dimensions.
- Margin behavior should be verified and unified so preview sizing and final artifact sizing agree.
- For Mobius catalog images, preset selection should update `mobiusOrientation` from the selected image aspect ratio, matching final artifact setup.

## Phase 1: Shared Board-Image Sizing Helpers

Goal: make preview sizing and final creation use one explicit mapping from image source to board options.

1. Add or extend shared helpers near `examples/react-crdt/src/apps/jigsaw/catalogImageProcessing.ts`.
   - Keep `catalogImageSizeForBoardOptions(...)` if still useful.
   - Add a helper that returns updated board options for a catalog image, not just an `imageSize`.
   - Suggested shape:

     ```ts
     export function boardOptionsForCatalogImage(
         image: PuzzleCatalogImage,
         options: JigsawBoardOptions,
     ): JigsawBoardOptions
     ```

2. In that helper, set:
   - `imageName: image.title`
   - `imageSize` from the same processed catalog variant that `processPuzzleCatalogImage(...)` will fetch.
   - `mobiusOrientation` when `options.type === 'voronoi' && options.surface === 'mobius'`, using the selected/processed image aspect ratio the same way final artifact setup does.

3. Add a stock reset helper.
   - Preserve user board controls such as type, surface, shape, shapes across, tabs, seed, jitter, and margin.
   - Clear `imageName`, image artifacts/files, and catalog-specific state at the call sites.
   - Reset `imageSize` to the default stock content size for the current board type.

4. Verify margin semantics before changing behavior.
   - Compare `catalogImageSizeForBoardOptions(...)`, `processJigsawImageDataUrl(...)`, and `contentImageSizeForArtifact(...)`.
   - Add a pure test that proves the preview `imageSize` used for a catalog image with margin matches the final board artifact `imageSize`.
   - If the test exposes drift, update the shared helper and the final artifact path together rather than patching only the preview.

## Phase 2: Local Jigsaw Creator Alignment

Goal: keep the existing standalone jigsaw document creator behavior correct while moving to the shared helpers.

1. Update `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`.
   - Replace inline catalog sizing in `updateCatalogImage(...)` with the shared catalog board-options helper.
   - When switching to `catalog`, apply the helper for the current selected catalog image immediately.
   - When switching to `stock`, use the stock reset helper so the preview state and submitted options are intentional.

2. Recompute catalog-backed dimensions after board option changes.
   - Wrap the `JigsawBoardCreator` `onChange` handler.
   - If `imageMode === 'catalog'`, reapply the selected catalog image to the next board options before storing them.
   - Avoid recomputing for upload unless the existing upload processing path already does so.

3. Preserve validation/prepare behavior.
   - `documentInit.validate(...)` should still reject missing catalog ids.
   - `documentInit.prepare(...)` should still process the selected catalog image before artifact creation.

## Phase 3: Jigsaw Strangers Create Flow

Goal: fix the reported preview bug and make public/random games deterministic from preview through submit.

1. Import the shared catalog board-options helper and catalog lookup helper in `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`.

2. Track a hidden random catalog selection.
   - Add state for a concrete random catalog image id or image object.
   - Initialize it when the form starts in `random-catalog`.
   - Reroll only when entering `random-catalog` from another image mode or when an explicit future reroll action is added.
   - Do not render the selected random image title or thumbnail.

3. Replace direct image-mode changes with an image-source transition helper.
   - `catalog`: apply the selected visible catalog image to `settings`.
   - `random-catalog`: apply the hidden random catalog image to `settings`.
   - `stock`: apply stock board dimensions and clear upload/catalog display state as appropriate.
   - `upload`: keep the existing upload processing flow.

4. Replace the preset picker callback.
   - Instead of only `setCatalogImageId(nextId)`, resolve the image and apply the shared catalog board-options helper to `settings`.
   - Clear form errors in the same transition.

5. Recompute catalog-backed dimensions after board option changes.
   - Wrap `JigsawBoardCreator` `onChange`.
   - If `imageMode === 'catalog'`, reapply the visible selected preset to the next settings.
   - If `imageMode === 'random-catalog'`, reapply the hidden random preset to the next settings.
   - Keep upload processing behavior driven by the existing `useEffect`.

6. Use the same selected catalog image on submit.
   - For `catalog`, submit the visible selected image.
   - For `random-catalog`, submit the hidden random image already used for preview dimensions.
   - Remove the current submit-time fresh `randomPuzzleCatalogImage()` call, because that can create a different board than the preview described.

## Phase 4: Mobius And Margin Consistency

Goal: close the two known places where preview and final board generation can diverge.

1. Add a pure helper for Mobius catalog orientation if needed.
   - Match `mobiusOrientationForImageArtifact(...)`: landscape or square images become horizontal; portrait images become vertical.
   - Base the decision on the processed catalog image dimensions that will become the image artifact.

2. Ensure catalog preview dimensions use the post-orientation board options.
   - For Mobius, set orientation first, then compute the image size for that orientation.
   - Confirm the generated preview SVG `viewBox` matches the final generated board after `processPuzzleCatalogImage(...)`.

3. Lock margin behavior with tests.
   - Cover plane with nonzero margin.
   - Cover torus, where margin is disabled.
   - Cover Mobius with nonzero margin and both orientations.

## Phase 5: Regression Tests

Goal: prove the UI wiring changes the SVG dimensions, not only stored ids.

1. Add or extend `examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.test.tsx`.
   - Render with default image size and record the preview SVG `viewBox`/`width`/`height`.
   - Rerender with a different `imageSize`.
   - Assert the SVG dimensions change.

2. Add local creator coverage in `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts` or a component test for `JigsawApp`.
   - Switch to catalog.
   - Choose a preset with a non-default aspect ratio.
   - Assert the preview SVG dimensions match the selected preset-derived board options.
   - Change a board setting that affects the catalog variant target and assert dimensions are recomputed when applicable.

3. Add jigsaw-strangers coverage in `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`.
   - Public create starts in `random-catalog`; assert the preview SVG dimensions correspond to the hidden random preset and are not the stale default when the random preset differs.
   - Switch to explicit `catalog`, choose a non-default preset, and assert preview SVG dimensions change.
   - Submit a `random-catalog` game and assert the created session uses the same catalog image/board dimensions that powered the preview.

4. Add pure helper tests.
   - Catalog helper returns expected `imageSize` for landscape and portrait images.
   - Catalog helper updates Mobius orientation from image aspect ratio.
   - Stock helper resets image dimensions and clears image naming without losing core board controls.
   - Margin helper behavior matches final artifact generation.

## Phase 6: Verification

Run focused example tests from `examples/react-crdt`:

```sh
npm exec vitest -- run src/apps/jigsaw/JigsawBoardCreator.test.tsx
npm exec vitest -- run src/apps/jigsaw/JigsawPresetImagePicker.test.tsx
npm exec vitest -- run src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
```

Run the broader jigsaw unit tests if shared sizing or artifact helpers changed:

```sh
npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts
```

Run typechecking/build verification if helper exports or create-flow types changed:

```sh
npm run build:jigsaw-strangers
```

Optional browser check:

```sh
npm run dev:jigsaw-strangers
```

Then manually open public create, switch between `random-catalog`, `catalog`, `stock`, and `upload`, and confirm the SVG preview aspect ratio follows the board that will be created.

## Implementation Notes

- Keep the selected random catalog image hidden, but make it stable for the current create form so preview and submit agree.
- Prefer shared pure helpers over duplicating catalog sizing logic in both create flows.
- Do not make network requests just to size the preview; the catalog metadata already contains variant dimensions.
- Avoid changing the visual preset picker for this task.
- Keep changes scoped to create-time board options, image-source transitions, and tests.
