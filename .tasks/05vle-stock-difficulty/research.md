# Research: Wikimedia Catalog Image Difficulty

## Goal

Add manual difficulty labels to the Wikimedia preset image catalog used by the jigsaw puzzle flows:

- Each catalog image should be categorized as `easy`, `medium`, or `hard`.
- A small single-file Bun server should let a person review the images and write the selected difficulty back to `examples/react-crdt/src/apps/jigsaw/catalogImages.generated.ts`.
- The preset image picker UI should group images by difficulty.

## Current Code Shape

Relevant files:

- `examples/react-crdt/src/apps/jigsaw/catalogImages.generated.ts`
- `examples/react-crdt/src/apps/jigsaw/catalogImages.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawPresetImagePicker.tsx`
- `examples/react-crdt/src/apps/jigsaw/catalogImageProcessing.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.ts`
- `examples/react-crdt/scripts/generate-wikimedia-catalog.ts`
- `examples/react-crdt/package.json`
- `examples/react-crdt/src/style.css`
- `examples/react-crdt/src/apps/jigsaw/catalogImages.test.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawPresetImagePicker.test.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.test.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`

The shared jigsaw catalog already exists. `catalogImages.generated.ts` exports `generatedPuzzleCatalogImages` as a JSON-shaped object literal followed by `as const`; there are currently 98 entries. Each entry has id/title/credit/license/source/thumbnail/original dimensions/MIME plus three image variants.

`catalogImages.ts` defines the runtime `PuzzleCatalogImage` type and validation helper. The type currently has no difficulty field:

```ts
export type PuzzleCatalogImage = {
    readonly id: string;
    readonly title: string;
    readonly credit: string;
    readonly license: string;
    readonly sourceUrl: string;
    readonly thumbnailUrl: string;
    readonly thumbnailWidth: number;
    readonly thumbnailHeight: number;
    readonly originalWidth: number;
    readonly originalHeight: number;
    readonly mimeType: string;
    readonly variants: readonly PuzzleCatalogImageVariant[];
};
```

`jigsaw-strangers/catalogImages.ts` is only a compatibility re-export from `../jigsaw/catalogImages`, so catalog difficulty should be implemented in the shared jigsaw module, not separately for strangers.

`JigsawPresetImagePicker` is already shared by the solo/local jigsaw app and the jigsaw-strangers create flow. It renders a selected preset button and a modal containing a single flat thumbnail grid. Grouping here will affect both apps unless the component grows a prop to opt out.

`JigsawStrangersCreate` has four image modes for private games and defaults public games to `random-catalog`. When explicit `catalog` mode is selected, it renders the shared picker. When `random-catalog` is used, it picks uniformly from all `puzzleCatalogImages` through `randomPuzzleCatalogImage()`.

## Data Model Recommendation

Add a required catalog difficulty string:

```ts
export type PuzzleCatalogDifficulty = 'easy' | 'medium' | 'hard';
```

Then add:

```ts
readonly difficulty: PuzzleCatalogDifficulty;
```

to `PuzzleCatalogImage`.

Recommended order and labels:

```ts
export const puzzleCatalogDifficultyOrder = ['easy', 'medium', 'hard'] as const;
export const puzzleCatalogDifficultyLabels = {
    easy: 'Easy',
    medium: 'Medium',
    hard: 'Hard',
} satisfies Record<PuzzleCatalogDifficulty, string>;
```

Add a helper such as `puzzleCatalogImagesByDifficulty(images = puzzleCatalogImages)` that returns groups in stable `easy`, `medium`, `hard` order while preserving the current catalog order inside each group. This keeps the picker simple and gives tests a pure target.

`validatePuzzleCatalogImages(...)` should reject entries whose `difficulty` is missing or not one of the three allowed values. Once the type is required, the generated file must be updated in the same implementation pass or TypeScript will fail at:

```ts
export const puzzleCatalogImages: readonly PuzzleCatalogImage[] = generatedPuzzleCatalogImages;
```

## Generated File Caveat

The requested write target is `catalogImages.generated.ts`, but `scripts/generate-wikimedia-catalog.ts` currently rewrites that file from Wikimedia API data and does not preserve local annotations. If difficulty is stored in the generated file, rerunning `npm run jigsaw:catalog` will erase it unless the generator is updated.

Recommended approach:

1. Keep `difficulty` in `catalogImages.generated.ts` because that matches the task request.
2. Teach `generate-wikimedia-catalog.ts` to read existing generated entries before fetching metadata.
3. Preserve existing difficulty by stable key, preferably `id`, with fallback to `sourceUrl` or normalized title if ids ever change.
4. For newly discovered images, write a safe initial difficulty only if that policy is accepted. Otherwise fail with a clear message that new images need classification.

A sidecar manual file such as `catalogImageDifficulties.ts` would be cleaner from a generated-data perspective, but it does not match the requested "updates the catalogImages.generated.ts" behavior.

## Bun Review Server

Add a single-file script under `examples/react-crdt/scripts`, for example:

```text
examples/react-crdt/scripts/categorize-wikimedia-difficulty.ts
```

Add a package script:

```json
"jigsaw:catalog:difficulty": "bun scripts/categorize-wikimedia-difficulty.ts"
```

Suggested runtime:

- `Bun.serve({hostname: '127.0.0.1', port: 18889, ...})`
- `GET /` returns embedded HTML/CSS/JS.
- `GET /api/catalog` returns catalog entries plus progress counts.
- `POST /api/difficulty` accepts `{id, difficulty}` and rewrites `catalogImages.generated.ts`.

The generated file is JSON-shaped TypeScript, so the server can parse it without evaluating arbitrary code:

1. Read `catalogImages.generated.ts`.
2. Extract the array between `export const generatedPuzzleCatalogImages = ` and ` as const;`.
3. `JSON.parse(...)` the extracted text.
4. Validate ids and difficulty values.
5. Rewrite using the same formatting as the generator:

```ts
// Generated by scripts/generate-wikimedia-catalog.ts. Do not edit by hand.

export const generatedPuzzleCatalogImages = ${JSON.stringify(entries, null, 4)} as const;
```

Because the file is source-controlled and small, immediate write-on-classification is acceptable and reduces lost work. The server should keep writes serialized in memory so rapid key presses do not interleave file writes.

Suggested UI:

- A left or top thumbnail list with status for all 98 images.
- A large selected preview using the smallest useful variant, probably the `1440` target variant.
- Buttons for `Easy`, `Medium`, and `Hard`.
- Keyboard shortcuts `1`, `2`, `3` or `E`, `M`, `H`.
- Next/previous controls and auto-advance after categorizing.
- Filters for `Uncategorized`, `Easy`, `Medium`, `Hard`, and `All`.
- Counts in the header so it is clear when all images have been reviewed.
- Title, credit, license, source link, dimensions, and current id for context.

The server can treat missing difficulty as `null` or `uncategorized` internally while still writing only `easy`, `medium`, or `hard` values to the catalog. It should not expose the public internet; bind to localhost only.

## Picker Grouping

Update `JigsawPresetImagePicker` to group by difficulty in the modal.

The simplest shared design is sectioned grids:

```tsx
{groups.map((group) => (
    <section className="jigsawPresetGroup" aria-labelledby={headingId}>
        <h3 id={headingId}>Easy</h3>
        <div className="jigsawPresetGrid">...</div>
    </section>
))}
```

This keeps every image visible and preserves the existing button behavior. It also satisfies "group them" more directly than a filter-only UI.

Recommended picker details:

- Show difficulty labels in order: Easy, Medium, Hard.
- Preserve current catalog order inside each group.
- Hide empty groups only if all images are classified and a group is genuinely empty. During rollout, an `Uncategorized` group may be useful, but the final catalog model should not include that as a persisted difficulty.
- Consider a small difficulty badge in the selected preset summary, especially if the modal is grouped and the selected image is not otherwise contextualized.
- Keep existing accessible button names by title so tests and users can still find images by title.

CSS changes should stay in `examples/react-crdt/src/style.css` near the existing `.jigsawPreset*` rules. The current modal already scrolls, and each grid item has stable thumbnail dimensions.

## Random Catalog Behavior

Current random selection is uniform over all images:

```ts
randomPuzzleCatalogImage()
```

The task does not explicitly ask for random selection by difficulty. If grouped difficulty is only a browsing aid, leave random behavior unchanged. If public games should avoid hard images by default, add an explicit helper later, for example:

```ts
randomPuzzleCatalogImage({difficulty: 'easy'})
```

or a create-form control for random difficulty. This is a product decision, not required for the first pass unless clarified.

## Testing Notes

Update or add focused tests:

- `catalogImages.test.ts`
  - every generated entry has a valid difficulty
  - grouping helper returns `easy`, `medium`, `hard` in stable order
  - malformed difficulty is rejected
- `jigsaw-strangers/catalogImages.test.ts`
  - keep the re-export coverage aligned with the shared catalog validation
- `JigsawPresetImagePicker.test.tsx`
  - render grouped headings
  - select an image from a non-first group
  - keep current Escape and fallback-selection tests
- `JigsawStrangersApp.test.tsx`
  - existing public create test should still be able to open the picker and choose a preset by title

Optional script-level tests:

- Import pure helpers from the Bun review server under `import.meta.main` guard and test parsing/rewriting on a temp generated catalog string.
- If keeping the server strictly single-file with no exported helpers, at least manually smoke it with `bun scripts/categorize-wikimedia-difficulty.ts` and verify a copied generated file round-trips cleanly before editing the real catalog.

Suggested verification commands:

```sh
npm exec vitest -- run src/apps/jigsaw/catalogImages.test.ts src/apps/jigsaw/JigsawPresetImagePicker.test.tsx src/apps/jigsaw-strangers/catalogImages.test.ts src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
npm exec tsc -- -p tsconfig.json --noEmit
```

Run those from `examples/react-crdt`.

## Risks

- Manual difficulty in a generated file can be accidentally wiped by the Wikimedia generator unless preservation is added.
- Adding a required difficulty field before the generated file is updated will break typecheck.
- Difficulty semantics can be subjective. Without a short rubric, future classifications may drift.
- The shared picker is used by both solo jigsaw and jigsaw-strangers. Grouping there may be desirable, but it is broader than "with strangers" only.
- Public games currently default to random catalog images. If hard images are undesirable for public defaults, random behavior needs a separate product decision.
- Directly rewriting a TypeScript file from a local server is fine for this repo workflow, but the server should keep parsing/writing deliberately narrow and bind to localhost.

## Open Questions

1. Should difficulty be purely image-based, or should it account for expected puzzle settings such as piece count, surface, tabs, and monotile/voronoi?
    - it's just a subjective assessment based on the image
2. What rubric should reviewers use? For example, easy might mean distinct objects and strong color regions, hard might mean repeated texture, low contrast, or many similar details.
    - subjective, I just decide
3. Should every image be forced to `easy`, `medium`, or `hard` before the code change lands, or is an internal `uncategorized` state acceptable during review?
    - uncategorized is fine
4. Should rerunning `npm run jigsaw:catalog` fail on new unclassified images, or should it default new images to `medium` until reviewed?
    - uncategorized default
5. Should public `random-catalog` choose from all difficulties, or should public games default to easy/medium images?
    - choose from all for now
6. Should the difficulty grouping appear in both solo jigsaw and jigsaw-strangers, or only in the strangers create flow?
    - both
7. Should the picker expose difficulty as section headers only, or also as tabs/filters and badges?
    - section headers
