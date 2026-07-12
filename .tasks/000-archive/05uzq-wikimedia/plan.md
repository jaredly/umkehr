# Plan: Wikimedia Commons Jigsaw Presets

## Decisions

- Ship presets in both the solo/local jigsaw document creation flow and `jigsaw-strangers`.
- Use every image currently listed in `examples/react-crdt/src/apps/jigsaw/stockImages.ts`.
- Generate catalog metadata through an explicit checked-in update step. Do not make normal build or CI depend on live Wikimedia API calls.
- Keep `JigsawImageArtifact.catalogAttribution` as `{title, credit, license, sourceUrl}` for now.
- Offer a retry when a selected preset fails to fetch or process during board creation.
- Improve actual puzzle image resolution, not only remote source URL resolution. The current processing path caps image artifacts at `720` max edge, so this task needs adaptive processed image sizes for larger puzzles.

## Phase 1: Adaptive Image Resolution

Goal: make image-backed puzzles capable of higher useful resolution before wiring in Wikimedia presets.

Add a shared resolution helper, likely near `jigsawImageProcessing.ts` or `catalogImages.ts`.

- Add a target max-edge policy based on generated/estimated piece count:
  - small puzzles: about `1440`
  - medium puzzles: about `2200`
  - large puzzles: about `3000`
- Use `3000` as the target for roughly 500-piece puzzles.
- Keep a hard cap so uploads/catalog images cannot accidentally create extreme artifact sizes.
- Compute piece count from the current board options using the same generation path, or a helper that mirrors it closely enough for resolution selection.
- For Mobius boards, preserve the existing even-dimension and doubled-source behavior.

Update image processing.

- Change `processedJigsawImageSize(...)` or add a sibling helper so it accepts a target max edge instead of always using `JIGSAW_IMAGE_SIZE`.
- Update `processJigsawImageDataUrl(...)` to accept an optional `targetMaxEdge`.
- Use the adaptive target for preset images.
- Consider using the same adaptive target for uploaded images so high-piece custom puzzles are not stuck at 720px either.
- Keep stock hue puzzles using current default dimensions unless there is a specific reason to enlarge them.

Tests:

- Unit-test target max edge selection for representative small, medium, and 500-ish piece boards.
- Unit-test that processed image size respects the selected target max edge and never upscales beyond source dimensions.
- Update existing image-size tests that assume catalog/upload artifacts are capped at 720.

## Phase 2: Generated Wikimedia Catalog

Goal: turn the raw Commons URL list into committed structured metadata with thumbnails and size variants.

Add a generator script:

- `examples/react-crdt/scripts/generate-wikimedia-catalog.ts`
- package script, for example: `"jigsaw:catalog": "bun scripts/generate-wikimedia-catalog.ts"`

Keep normal `npm run build` independent from this script.

Generator behavior:

- Parse all Commons file URLs from `examples/react-crdt/src/apps/jigsaw/stockImages.ts`.
- Decode each URL into a Commons `File:...` title.
- Query `https://commons.wikimedia.org/w/api.php` using `action=query`, `prop=imageinfo`, `iiprop=url|size|mime|extmetadata`.
- Use `maxlag=5`.
- Send a descriptive user agent from the script.
- Use `iiextmetadatafilter` to fetch only attribution/license/title fields.
- Batch cautiously; do not request huge batches with `extmetadata`.
- Fail with a clear report for missing pages, missing `imageinfo`, non-raster MIME types, duplicate IDs, or missing required title/credit/license/source URL fields.

Generated metadata:

- Write `examples/react-crdt/src/apps/jigsaw/catalogImages.generated.ts`.
- Include all 98 current source images.
- Include thumbnail fields for the picker:
  - `thumbnailUrl`
  - `thumbnailWidth`
  - `thumbnailHeight`
- Include source/original metadata:
  - normalized Commons title
  - source page URL
  - original width/height
  - MIME type
  - credit
  - license
- Include multiple remote image variants rather than a single fixed "full" URL:

```ts
type PuzzleCatalogImageVariant = {
    targetMaxEdge: number;
    url: string;
    width: number;
    height: number;
};
```

- Generate variants for the supported target max edges, initially `1440`, `2200`, and `3000`.
- Compute each variant request from original dimensions:

```ts
const scale = Math.min(1, targetMaxEdge / Math.max(originalWidth, originalHeight));
const iiurlwidth = Math.max(1, Math.round(originalWidth * scale));
```

- Trust `thumbwidth`/`thumbheight` from the API response, not pixel labels embedded in URL paths.
- Strip HTML/entities from `extmetadata` during generation.
- Emit stable TypeScript with deterministic ordering and a "generated, do not edit" header.

Tests:

- Unit-test source URL parsing, ID generation, HTML stripping, target request-width calculation, and API response normalization using fixtures.
- Add a validation test that the generated catalog is non-empty, has 98 entries, has unique IDs, and every entry has thumbnails plus all expected variants.

## Phase 3: Shared Catalog Runtime

Goal: move the preset catalog out of `jigsaw-strangers` so both jigsaw entry points use one implementation.

Add shared jigsaw catalog modules:

- `examples/react-crdt/src/apps/jigsaw/catalogImages.ts`
- `examples/react-crdt/src/apps/jigsaw/catalogImageProcessing.ts`
- `examples/react-crdt/src/apps/jigsaw/catalogImages.generated.ts`

Refactor existing `jigsaw-strangers` modules.

- Move the current `PuzzleCatalogImage` type and helpers into `apps/jigsaw/catalogImages.ts`.
- Keep `findPuzzleCatalogImage`, `randomPuzzleCatalogImage`, and `validatePuzzleCatalogImages`.
- Replace or re-export `examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.ts` from the new shared module to reduce churn.
- Move `processPuzzleCatalogImage(...)` to the shared jigsaw area and optionally re-export from the old path temporarily.

Runtime variant selection:

- Add `catalogImageVariantForBoardOptions(image, options)` or equivalent.
- Select the smallest generated variant whose `targetMaxEdge` is at least the adaptive target for the current board.
- If no variant is large enough, use the largest variant.
- Fetch only the selected variant during creation/prepare.
- Preserve current attribution artifact shape:

```ts
catalogAttribution: {
    title: image.title,
    credit: image.credit,
    license: image.license,
    sourceUrl: image.sourceUrl,
}
```

Tests:

- Catalog validation rejects malformed variants and missing thumbnails.
- Variant selection picks small/medium/large URLs based on board options.
- `processPuzzleCatalogImage(...)` fetches the selected variant and preserves existing attribution shape.

## Phase 4: Preset Picker Modal

Goal: replace the preset `<select>` with a thumbnail modal and reuse it in both creation flows.

Add a component, likely:

- `examples/react-crdt/src/apps/jigsaw/JigsawPresetImagePicker.tsx`

Component behavior:

- Shows the currently selected preset with thumbnail, title, credit, and license.
- Has a `Choose` button that opens a modal.
- Modal uses `role="dialog"` and `aria-modal="true"`.
- Modal has a sticky header with title and Close button.
- Modal shows every catalog thumbnail in a responsive scrollable grid.
- Each option is a button with accessible text that includes the image title.
- Selected option has a visible selected state.
- Selecting an option updates the ID and closes the modal.
- Close works through Close button, backdrop click, and Escape.
- Thumbnails use `loading="lazy"` and stable dimensions to avoid layout jump.

Styling:

- Add shared styles to `examples/react-crdt/src/style.css`.
- Reuse the document-manager modal visual pattern where practical.
- Avoid adding catalog-specific styles to `jigsawStrangers.css` unless shell layout needs it.
- Keep text and buttons from overflowing on mobile.

Tests:

- Component test opens the modal, renders thumbnails, selects an image, closes, and reports the selected ID.
- Component test closes on Escape/backdrop.
- Component test handles a missing selected ID by falling back to the first catalog image.

## Phase 5: Solo Jigsaw Creation Flow

Goal: add Wikimedia presets to the normal `jigsawApp` document initialization UI.

Update `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`.

- Extend `JigsawDocumentInitParams` with image source state:

```ts
imageMode?: 'stock' | 'upload' | 'catalog';
catalogImageId?: string;
```

- Default to stock hue unless there is a better existing UX reason to default to catalog.
- Add an image source control with Stock, Upload, and Preset options.
- Render the preset picker when `imageMode === 'catalog'`.
- Keep upload validation and max-size behavior.
- Clear upload state when switching to Stock or Preset.
- Clear catalog state only if the selected ID disappears from the catalog.

Update validation/prepare.

- `validate(...)` should reject malformed catalog IDs.
- `prepare(...)` should:
  - process upload when `imageMode === 'upload'`
  - process selected catalog image when `imageMode === 'catalog'`
  - leave stock hue with no image artifact
- If catalog fetch/process fails, surface the error and keep the selected catalog ID so the user can retry.
- A retry can be implemented by submitting again or by showing an explicit retry action after failure; the UI should make retry possible without reselecting the image.

Tests:

- `jigsawApp.documentInit.validate(...)` accepts valid catalog IDs and rejects missing IDs.
- `prepare(...)` processes a selected catalog image and stores attribution.
- Failed catalog processing returns a create error without losing the selected preset.
- Existing upload and stock hue tests still pass.

## Phase 6: Jigsaw Strangers Creation Flow

Goal: replace NASA presets with Wikimedia presets in private and public multiplayer creation.

Update `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`.

- Import catalog helpers and processing from the shared jigsaw modules.
- Replace the explicit preset `<select>` with `JigsawPresetImagePicker`.
- Keep `random-catalog` behavior, but select from all generated Wikimedia presets.
- When creating, process the selected/random preset with adaptive resolution and selected variant.
- If preset fetch/process fails:
  - show the error
  - keep the selected preset/settings
  - present a retry path without requiring the user to reselect the image
- Ensure public games still never send image URL/title/artifact data to the lobby.

Tests:

- Update `JigsawStrangersApp.test.tsx` and related create tests so they no longer depend on NASA IDs/text.
- Add a create-flow test that opens the preset modal and selects a Wikimedia preset.
- Add a retry test for catalog fetch failure.
- Keep the public-create test that upload controls are hidden for public games.

## Phase 7: E2E And Test Helper Updates

Goal: update integration coverage and network stubs for Wikimedia.

Update helpers:

- `examples/react-crdt/tests/helpers/jigsawStrangers.ts`
  - replace `https://www.nasa.gov/**` routing with `https://upload.wikimedia.org/**`
  - update default preset ID to a generated Wikimedia ID
  - keep the tiny PNG response and CORS headers

Update privacy assertions:

- Replace NASA-specific regex assertions with checks that public lobby and join screens do not expose catalog image titles, image URLs, or source hostnames.
- Avoid brittle assertions against one exact generated title unless the test is explicitly selecting that preset.

E2E coverage:

- Update existing public-create flows to select from the modal when an explicit preset is needed.
- Keep `random-catalog` smoke flows simple if they do not need to exercise the modal.
- Ensure both public and private catalog creation paths still reach a visible board.

## Phase 8: Verification

Run focused unit/component tests:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers
```

Run generated-catalog validation:

```sh
cd examples/react-crdt
npm run jigsaw:catalog
npm exec vitest -- run src/apps/jigsaw/catalogImages
```

Run build checks:

```sh
cd examples/react-crdt
npm run build
npm run build:jigsaw-board-creator
npm run build:jigsaw-strangers
```

Run e2e smoke where relevant:

```sh
cd examples/react-crdt
npm run test:e2e:smoke
npm run test:e2e:jigsaw-strangers-static
```

Manual checks:

- Create a solo jigsaw document with stock hue.
- Create a solo jigsaw document with upload.
- Create a solo jigsaw document with a selected Wikimedia preset.
- Open the preset modal on desktop and mobile widths and verify thumbnails, selection, close, and retry behavior.
- Create private and public `jigsaw-strangers` games with selected presets.
- Create a public game with random preset.
- Confirm image attribution still appears in-game.
- Confirm public lobby screens do not expose image titles, source URLs, or image artifacts.
- Try a high-piece preset puzzle and verify the resulting image is materially sharper than the old 720px path.
