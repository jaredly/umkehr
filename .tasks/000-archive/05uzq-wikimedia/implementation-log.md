# Implementation Log: Wikimedia Commons Jigsaw Presets

## Phase 1: Adaptive Image Resolution

- Started by tracing the current upload/catalog processing path.
- Found that `processedJigsawImageSize(...)` in `examples/react-crdt/src/apps/jigsaw/artifacts.ts` always caps image artifacts at the default `JIGSAW_IMAGE_SIZE` max edge of `720`, so larger Wikimedia URLs would not improve puzzle image quality without changing this path.
- Added adaptive target max-edge helpers in `examples/react-crdt/src/apps/jigsaw/artifacts.ts`: small puzzles target `1440`, medium puzzles target `2200`, and large puzzles target `3000`.
- Updated `processJigsawImageDataUrl(...)` so upload/catalog processing uses the adaptive target by default, while `processedJigsawImageSize(...)` still preserves its old 720px default when called directly without a target.
- Added focused tests for explicit target sizing and target selection.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts` passed with 137 tests.

Issues/workarounds:

- The larger remote source alone was not sufficient because the old canvas-processing step would have downscaled it back to 720px.

## Phase 2: Generated Wikimedia Catalog

- Added `examples/react-crdt/src/apps/jigsaw/wikimediaCatalogGenerator.ts` with pure helpers for source parsing, Commons title decoding, ID generation, metadata cleanup, and target-width calculation.
- Added `examples/react-crdt/scripts/generate-wikimedia-catalog.ts` and the explicit package script `npm run jigsaw:catalog`.
- Generated `examples/react-crdt/src/apps/jigsaw/catalogImages.generated.ts` with all 98 Wikimedia Commons entries, thumbnails, original metadata, and `1440`/`2200`/`3000` image variants.
- Verification: helper tests passed with `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/wikimediaCatalogGenerator.test.ts`.

Issues/workarounds:

- The sandbox blocked Bun network access for the generator, so the update step needed network approval.
- The first approved run hit Wikimedia HTTP 429 responses. Added request pacing, retry/backoff, and explicit `User-Agent`/`Api-User-Agent` headers.
- One Commons metadata field included hidden style/CSS content in an `Artist` value. Updated metadata cleanup to strip style/script blocks and changed credit preference to `Attribution` before `Artist`.

## Phase 3: Shared Catalog Runtime

- Added shared `examples/react-crdt/src/apps/jigsaw/catalogImages.ts` with catalog types, validation, find/random helpers, and generated catalog export.
- Added shared `examples/react-crdt/src/apps/jigsaw/catalogImageProcessing.ts` with adaptive variant selection and preset image processing.
- Replaced the old `jigsaw-strangers` catalog and processing modules with compatibility re-exports from the shared jigsaw modules.
- Added/updated catalog validation and variant-selection tests.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/catalogImages.test.ts examples/react-crdt/src/apps/jigsaw/wikimediaCatalogGenerator.test.ts examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.test.ts` passed with 12 tests.

## Phase 4: Preset Picker Modal

- Added reusable `examples/react-crdt/src/apps/jigsaw/JigsawPresetImagePicker.tsx`.
- Added shared picker/modal/grid styles in `examples/react-crdt/src/style.css`.
- The picker falls back to the first catalog image if the selected ID is stale, opens a `role="dialog"` modal, supports Escape close, and selects by thumbnail button.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/JigsawPresetImagePicker.test.tsx` passed with 3 tests.

## Phase 5: Solo Jigsaw Creation Flow

- Extended `JigsawDocumentInitParams` with `imageMode` and `catalogImageId`.
- Added Stock hue, Upload, and Preset image-source controls to the solo jigsaw document creation UI.
- Wired preset preparation through the shared Wikimedia catalog processor.
- Kept retry behavior simple for solo creation: if preset fetch/processing fails, document creation reports the error and the selected preset remains available for another submit.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts examples/react-crdt/src/apps/jigsaw/catalogImages.test.ts examples/react-crdt/src/apps/jigsaw/JigsawPresetImagePicker.test.tsx` passed with 144 tests.

## Phase 6: Jigsaw Strangers Creation Flow

- Updated `JigsawStrangersCreate` to use the shared `JigsawPresetImagePicker` for explicit preset selection.
- Kept random preset behavior and deferred remote image fetching until game creation.
- Updated component tests away from NASA-specific preset assumptions and verified the public-create modal selection path.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` passed with 26 tests.

## Phase 7: E2E And Test Helper Updates

- Updated Playwright `routeCatalogImages(...)` to intercept `https://upload.wikimedia.org/**` instead of NASA URLs.
- Updated public-game helper preset selection to use the thumbnail modal.
- Replaced NASA-specific privacy assertions with checks for catalog/image data leakage.
- Removed remaining NASA-only test fixtures/assertions from the React example test tree.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts examples/react-crdt/src/apps/jigsaw/catalogImages.test.ts examples/react-crdt/src/apps/jigsaw/JigsawPresetImagePicker.test.tsx examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.test.ts` passed with 173 tests.

## Phase 8: Verification

- Verification: `npm run build` passed in `examples/react-crdt`.
- Verification: `npm run build:jigsaw-strangers` passed.
- Verification: `npm run build:jigsaw-board-creator` passed.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw examples/react-crdt/src/apps/jigsaw-strangers` passed with 233 tests.
- Verification: `npm run test:e2e:jigsaw-strangers-static` passed with 1 Playwright test.

Issues/workarounds:

- Build commands printed `Error connecting to agent: Operation not permitted` before running, but exited successfully.
- Vite reported existing large chunk warnings for the full app and jigsaw-strangers build.
- The task source file `examples/react-crdt/src/apps/jigsaw/stockImages.ts` is currently untracked in git but required by the generator.
