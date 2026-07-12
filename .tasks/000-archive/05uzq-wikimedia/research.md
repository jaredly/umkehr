# Research: Wikimedia Commons Jigsaw Presets

## Goal

Replace the small hard-coded NASA preset catalog in `examples/react-crdt` with the Wikimedia Commons image list in `examples/react-crdt/src/apps/jigsaw/stockImages.ts`.

Expected behavior:

- Choosing a preset image opens a modal/grid of thumbnails instead of a plain select.
- Creating the board fetches the selected full or appropriately scaled image only then.
- A generation step resolves each Commons file into thumbnail metadata and a sensible non-4k image URL via the Wikimedia API.

## Current Code Shape

Relevant files:

- `examples/react-crdt/src/apps/jigsaw/stockImages.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsawImageProcessing.ts`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/catalogImageProcessing.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.test.ts`
- `examples/react-crdt/tests/helpers/jigsawStrangers.ts`

`stockImages.ts` is currently a raw string containing 98 Commons file-page URLs plus copied page titles. It is not imported anywhere.

`jigsaw-strangers/catalogImages.ts` is the active preset catalog. Its `PuzzleCatalogImage` type currently has:

```ts
{
    id: string;
    title: string;
    credit: string;
    license: string;
    sourceUrl: string;
    imageUrl: string;
    width: number;
    height: number;
}
```

The current catalog has 3 NASA images. `JigsawStrangersCreate` offers `catalog` and `random-catalog` modes, but the explicit picker is just a `<select>`. On submit, it calls `processPuzzleCatalogImage(...)`, which fetches `image.imageUrl`, converts the Blob to a data URL, and passes it through `processJigsawImageDataUrl(...)`. That is already the right runtime shape for "fetch the full image on board creation."

The public lobby metadata path already avoids leaking image data. The image artifact is attached to the local session/artifacts, while `publicLobbyMetadataForJigsawSettings(...)` strips image-bearing payloads. Existing tests assert that NASA/image terms do not appear in public lobby surfaces.

The solo/local jigsaw document init in `JigsawApp.tsx` only supports upload or stock hue. It does not expose catalog presets yet. `JigsawBoardCreator` accepts an `imageControl` prop, which is a useful extension point for a shared preset picker.

## Image Processing Constraints

`JIGSAW_IMAGE_SIZE` is `720x540`. `processedJigsawImageSize(...)` scales any uploaded/catalog image so its longest edge is at most `720`, with even-dimension adjustments for Mobius boards.

That means the runtime does not need a 4k source. A good default for generated `imageUrl` is a scaled Commons URL whose longest edge is around `1440`:

- It avoids multi-megabyte 4k downloads for common cases.
- It still gives the browser a 2x source before the final canvas downscale to `720`.
- It matches the task's "go down 1 or 2 sizes" intent.

The build script should compute scaled request width from the original dimensions. `iiurlwidth` is width-based, not longest-edge-based. For portrait images, asking for `iiurlwidth=1440` can still produce a source with a much taller longest edge. For example, a `1793x2689` image should request about `960` width to get a `960x1440` scaled result.

Wikimedia upload URLs appear CORS-friendly for this path. Sample `upload.wikimedia.org` image responses include `access-control-allow-origin: *`, and the existing Blob-to-data-URL flow avoids canvas tainting once the fetch succeeds.

## Wikimedia API Notes

Official docs checked:

- https://www.mediawiki.org/wiki/API:Query
- https://www.mediawiki.org/wiki/API:Imageinfo
- https://www.mediawiki.org/wiki/API:Etiquette

Use the Commons Action API endpoint:

```text
https://commons.wikimedia.org/w/api.php
```

Useful query shape:

```text
action=query
format=json
formatversion=2
titles=File:...
prop=imageinfo
iiprop=url|size|mime|extmetadata
iiurlwidth=320
iiextmetadatafilter=Artist|LicenseShortName|UsageTerms|Attribution|ObjectName|Credit|ImageDescription|LicenseUrl
iiextmetadatalanguage=en
maxlag=5
```

Important behavior:

- `imageinfo` returns file dimensions, byte size, original `url`, `descriptionurl`, and scaled `thumburl` when `iiurlwidth` is provided.
- `iiurlwidth` returns structured `thumbwidth` and `thumbheight`; trust those fields, not the pixel label embedded in the URL path.
- `responsiveUrls` may include larger alternatives, but the catalog only needs one thumbnail URL and one board-processing URL.
- `extmetadata` values are HTML-formatted and should be normalized during generation. Strip tags/entities for `credit`, `title`, and `license`.
- `extmetadata` is documented as expensive. Use `iiextmetadatafilter`, keep batch sizes modest, and cache/commit generated output.
- For non-interactive scripts, Wikimedia asks clients to use `maxlag`; it also recommends a descriptive `User-Agent` header or `Api-User-Agent` where a browser cannot set `User-Agent`.

Because every image needs the same thumbnail size but a potentially different board-processing width, use a two-pass script:

1. Batch source titles for original dimensions, thumbnail URL, MIME, description URL, and attribution/license metadata. Use `iiurlwidth=320` for modal thumbnails.
2. For each valid raster image, compute `fullRequestWidth` for a target max edge, probably `1440`, and query `imageinfo` again with that `iiurlwidth`.
3. Write a generated TypeScript catalog and fail loudly on missing pages, non-image MIME types, missing imageinfo, duplicate IDs, or missing required attribution fields.

## Recommended Data Model

Move the catalog to the jigsaw app area so both solo jigsaw and jigsaw-strangers can share it:

- `examples/react-crdt/src/apps/jigsaw/stockImages.ts`: raw source inventory, or rename to `stockImageSources.ts`.
- `examples/react-crdt/src/apps/jigsaw/catalogImages.generated.ts`: generated metadata.
- `examples/react-crdt/src/apps/jigsaw/catalogImages.ts`: type, validation, helpers, and re-export of generated data.
- Optional short-term compatibility re-export from `jigsaw-strangers/catalogImages.ts` to reduce churn.

Suggested catalog shape:

```ts
export type PuzzleCatalogImage = {
    id: string;
    title: string;
    credit: string;
    license: string;
    licenseUrl?: string;
    sourceUrl: string;
    imageUrl: string;
    width: number;
    height: number;
    thumbnailUrl: string;
    thumbnailWidth: number;
    thumbnailHeight: number;
    originalWidth: number;
    originalHeight: number;
    mimeType: string;
};
```

Keep `imageUrl`, `width`, and `height` as the board-processing URL and its scaled dimensions so `processPuzzleCatalogImage(...)` can stay mostly unchanged. Add thumbnail fields for the modal.

ID generation should be deterministic from the normalized Commons title, for example a slug of `File:001 Humpback whale...` without the `File:` prefix and extension. The script should detect collisions and append a stable short hash only when needed.

## UI Implementation Notes

Add a small `JigsawPresetImagePicker` component rather than making `JigsawBoardCreator` know about catalogs directly.

Expected picker behavior:

- The form shows a compact selected preset summary with thumbnail, title, license/credit text, and a "Choose" button.
- The button opens a modal with `role="dialog"` and `aria-modal="true"`.
- The modal contains all thumbnails in a scrollable responsive grid.
- Each option is a real button with image, title, selected state, and enough accessible name text to select it by title.
- Closing works by Close button, backdrop click, and preferably Escape.
- The selected value is just the catalog image ID; the full image is not fetched until create/submit.

There is an existing document manager modal in `examples/react-crdt/src/lib/documentArchive/index.tsx` and styles in `examples/react-crdt/src/style.css`, but no reusable modal component. Matching that local pattern is enough.

For `JigsawStrangersCreate`, replace the explicit preset `<select>` with the picker when `imageMode === 'catalog'`. Keep `random-catalog` as a lightweight option that does not open the modal.

For solo `JigsawApp`, decide whether catalog presets should be added now. If yes, extend `JigsawDocumentInitParams` with a catalog image ID/mode and make `documentInit.prepare(...)` fetch/process the selected catalog image. The existing upload `prepare(...)` path is the closest model.

## Build Script Sketch

Add a script such as:

- `examples/react-crdt/scripts/generate-wikimedia-catalog.ts`
- package script: `"jigsaw:catalog": "tsx scripts/generate-wikimedia-catalog.ts"` or `"bun scripts/generate-wikimedia-catalog.ts"` depending on the preferred runtime.

The repo already uses Bun for some example scripts, but the React example build uses Node/Vite/TypeScript. Either is workable; avoid adding a new dependency only for this if Bun is acceptable in this workspace.

High-level flow:

1. Parse `stockImages.ts` lines beginning with `https://commons.wikimedia.org/wiki/File:`.
2. Decode each URL path into a Commons file title. Do not rely on the copied display title after `|` except as a fallback.
3. Batch API requests with at most 50 titles per request when `iiurlwidth` is set.
4. Normalize the API page title and metadata.
5. Strip HTML from extmetadata with a small DOM-free helper or a deliberately simple HTML entity/tag cleanup suitable for generated trusted API text.
6. Compute a target board-processing request width:

```ts
const targetMaxEdge = 1440;
const scale = Math.min(1, targetMaxEdge / Math.max(originalWidth, originalHeight));
const requestWidth = Math.max(1, Math.round(originalWidth * scale));
```

7. Fetch the board-processing URL for each image with `iiurlwidth=requestWidth`.
8. Emit a stable, formatted `.generated.ts` file. Include a header saying not to edit by hand.

Do not make normal `npm run build` depend on live network access unless that is explicitly required. A committed generated catalog plus an explicit update script keeps builds deterministic and avoids surprising CI/network failures.

## Test Impact

Unit/component tests to update or add:

- Update `jigsaw-strangers/catalogImages.test.ts` to validate the Wikimedia catalog fields instead of NASA-specific assumptions.
- Add tests for source parsing and metadata normalization if the generator exposes pure helpers.
- Add a picker component test that opens the modal, shows thumbnails, selects an image, closes, and keeps the selected ID.
- Add/update create-form tests for `JigsawStrangersCreate` so explicit catalog selection no longer depends on `<select>`.
- If solo jigsaw gets presets, add `jigsawApp.documentInit.prepare(...)` tests for selected catalog IDs.

E2E/test helper updates:

- `tests/helpers/jigsawStrangers.ts` currently routes `https://www.nasa.gov/**`; change it to route `https://upload.wikimedia.org/**`.
- The default preset ID in helpers will need updating from `nasa-iss-aurora-glow`.
- Existing privacy assertions should switch from NASA-specific text to a generated Wikimedia title/ID, or just assert that image titles/URLs are not visible in the public lobby.

## Risks

- Some Commons pages may be missing, redirected, deleted, non-raster, or have incomplete metadata. The generator should fail with a clear per-title report.
- Licenses and attribution are not uniform. The current attribution model is minimal; Wikimedia/Commons content often benefits from keeping `licenseUrl` and source page links.
- `extmetadata` is HTML, so raw values should never be rendered directly.
- A modal with 98 thumbnails needs stable layout and lazy image loading to stay usable.
- Network-dependent generation can make CI flaky if wired into the normal build.
- The public lobby tests currently assert NASA strings are absent; these will fail until updated.

## Open Questions

- Should the preset modal be added only to `JigsawStrangersCreate`, or also to the solo/local `JigsawApp` document creation flow?
    - both
- What target board-processing source size should be generated: `720`, `1440`, `2048`, or something configurable? Given the current final canvas max edge is `720`, `1440` is the pragmatic default.
    - definitely bigger, we need much better resolution than we've been getting. 3000 along the longest edge is a good ballpark if we're doing like a 500 piece puzzle. For smaller puzzles, we can use smaller resolutions
- Should normal `npm run build` regenerate the catalog from Wikimedia, or should generation be an explicit checked-in update step?
    - explicit checked-in update step
- Should all 98 listed Commons files ship as presets, or should the generated script support filtering/curation before writing the app catalog?
    - yup all of those
- Should `JigsawImageArtifact.catalogAttribution` grow `licenseUrl` and maybe `sourceTitle`, or keep the existing `title/credit/license/sourceUrl` shape for now?
    - existing is fine
- What should happen if a selected preset image fails to fetch at creation time: block creation with the current error flow, fall back to stock hue, or offer a retry?
    - offer a retry
