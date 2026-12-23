# Plan: Wikimedia Catalog Image Difficulty

## Decisions

- Difficulty is a subjective, image-only assessment.
- There is no formal rubric; the reviewer chooses.
- `uncategorized` is an acceptable persisted/default state.
- New catalog entries from `npm run jigsaw:catalog` should default to `uncategorized`.
- Public `random-catalog` should continue choosing from all catalog images.
- Difficulty grouping should appear in both solo jigsaw and jigsaw-strangers because the picker is shared.
- The picker should use section headers, not tabs/filters/badges.

## Phase 1: Catalog Model

Goal: make difficulty a first-class catalog field while allowing incomplete review.

1. Update `examples/react-crdt/src/apps/jigsaw/catalogImages.ts`.
   - Add:

     ```ts
     export type PuzzleCatalogDifficulty = 'easy' | 'medium' | 'hard' | 'uncategorized';
     ```

   - Add `readonly difficulty: PuzzleCatalogDifficulty` to `PuzzleCatalogImage`.
   - Add difficulty order/label constants, likely:

     ```ts
     export const puzzleCatalogDifficultyOrder = ['easy', 'medium', 'hard', 'uncategorized'] as const;
     export const puzzleCatalogDifficultyLabels = {
         easy: 'Easy',
         medium: 'Medium',
         hard: 'Hard',
         uncategorized: 'Uncategorized',
     } satisfies Record<PuzzleCatalogDifficulty, string>;
     ```

   - Add `isPuzzleCatalogDifficulty(input)` for validation and script reuse if helpful.
   - Update `validatePuzzleCatalogImages(...)` to reject missing/invalid difficulty.

2. Add a grouping helper.
   - Add `puzzleCatalogImagesByDifficulty(images = puzzleCatalogImages)`.
   - Return groups in stable difficulty order.
   - Preserve original catalog order inside each group.
   - Include `uncategorized` when present so partially reviewed catalogs still render.

3. Export new type/helpers through `examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.ts`.

## Phase 2: Generated Catalog Preservation

Goal: make `difficulty` survive future Wikimedia catalog regeneration.

1. Update `examples/react-crdt/scripts/generate-wikimedia-catalog.ts`.
   - Before fetching, read existing `catalogImages.generated.ts` if it exists.
   - Parse the JSON-shaped exported array without evaluating the TypeScript file.
   - Build lookup maps by `id`, and optionally by `sourceUrl`.

2. When emitting each generated entry:
   - Preserve existing valid `difficulty` when the existing entry is found.
   - Use `difficulty: 'uncategorized'` for new entries.
   - Keep output deterministic with the existing `JSON.stringify(entries, null, 4)` formatting.

3. Consider extracting small pure helpers in the generator file.
   - `parseGeneratedCatalogSource(source)`
   - `generatedCatalogSource(entries)`
   - `difficultyForGeneratedEntry(entry, previousEntries)`

4. Update tests in `examples/react-crdt/src/apps/jigsaw/wikimediaCatalogGenerator.test.ts` if pure helpers are added or moved.

## Phase 3: Review Server

Goal: add a single-file Bun server for manual image difficulty review.

1. Add `examples/react-crdt/scripts/categorize-wikimedia-difficulty.ts`.
   - Use only Bun/runtime built-ins.
   - Bind to `127.0.0.1`.
   - Use a default port such as `18889`.
   - Print the local URL on startup.

2. Add the package script in `examples/react-crdt/package.json`.

   ```json
   "jigsaw:catalog:difficulty": "bun scripts/categorize-wikimedia-difficulty.ts"
   ```

3. Implement catalog file read/write helpers inside the single file.
   - Read `../src/apps/jigsaw/catalogImages.generated.ts`.
   - Extract and parse the exported array.
   - Validate ids and difficulty values.
   - Serialize writes so rapid requests do not interleave.
   - Rewrite the generated file immediately after each classification.

4. Implement API endpoints.
   - `GET /` returns embedded HTML/CSS/JS.
   - `GET /api/catalog` returns images, current difficulty, and counts.
   - `POST /api/difficulty` accepts `{id, difficulty}`.
   - Optional: `POST /api/difficulty` should also allow `uncategorized` so a mistaken classification can be cleared.

5. Implement the review UI.
   - Show a large preview using the smallest useful variant, probably target `1440`.
   - Show title, id, source link, credit, license, dimensions, and current difficulty.
   - Show all image thumbnails with reviewed/unreviewed state.
   - Provide `Easy`, `Medium`, `Hard`, and `Uncategorized` controls.
   - Support keyboard shortcuts: `1`, `2`, `3`, and maybe `0` for uncategorized.
   - Auto-advance after choosing a difficulty.
   - Show counts for total/easy/medium/hard/uncategorized.

## Phase 4: Seed Current Catalog

Goal: make the current generated catalog typecheck before manual review is complete.

1. Add `difficulty: 'uncategorized'` to every existing entry in `catalogImages.generated.ts`.
   - This can be done mechanically by the review server, by a one-off careful patch, or by running the updated generator once if network access is acceptable.
   - Avoid changing unrelated generated metadata.

2. Use the review server to categorize images as desired.
   - The implementation can land with some entries still `uncategorized` unless final review is required before shipping.

## Phase 5: Picker Grouping

Goal: group preset images by difficulty in both jigsaw creation flows.

1. Update `examples/react-crdt/src/apps/jigsaw/JigsawPresetImagePicker.tsx`.
   - Use `puzzleCatalogImagesByDifficulty(images)`.
   - Render section headers only: `Easy`, `Medium`, `Hard`, and `Uncategorized` when present.
   - Keep existing image buttons and accessible names by title.
   - Keep selection behavior unchanged.
   - Keep Escape/backdrop/Close behavior unchanged.

2. Update selected summary if needed.
   - Since badges were not requested, do not add a separate badge.
   - It is acceptable for the selected summary to remain title/credit/license only.

3. Update styles in `examples/react-crdt/src/style.css`.
   - Add `.jigsawPresetGroup` and heading styles near the existing `.jigsawPreset*` rules.
   - Preserve the current modal dimensions and thumbnail grid behavior.
   - Make section headers readable without making the modal feel heavier.

4. Leave random selection unchanged.
   - `randomPuzzleCatalogImage()` should continue choosing from all images, including `uncategorized`.

## Phase 6: Tests

Goal: cover the new data contract and picker behavior.

1. Update `examples/react-crdt/src/apps/jigsaw/catalogImages.test.ts`.
   - Assert the generated catalog validates.
   - Assert every image has a valid difficulty.
   - Assert malformed difficulty is rejected.
   - Add grouping-helper tests for order and within-group stability.

2. Update `examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.test.ts`.
   - Keep re-export validation aligned with shared catalog behavior.
   - Add a small assertion that difficulty metadata is exposed through the compatibility module.

3. Update `examples/react-crdt/src/apps/jigsaw/JigsawPresetImagePicker.test.tsx`.
   - Add test images spanning at least two difficulties plus `uncategorized`.
   - Assert section headers render.
   - Assert selecting an image from a later section works.
   - Keep existing Escape and missing-selection fallback tests.

4. Update `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` only if the public-create picker assertions need different queries after grouping.

5. Add generator/server tests if helpers are extractable without compromising the single-file server requirement.
   - Prefer testing pure parsing/serialization helpers with temp source strings.
   - Avoid tests that require starting the server unless the local test pattern already exists.

## Phase 7: Verification

Run from `examples/react-crdt`:

```sh
npm exec vitest -- run src/apps/jigsaw/catalogImages.test.ts src/apps/jigsaw/wikimediaCatalogGenerator.test.ts src/apps/jigsaw/JigsawPresetImagePicker.test.tsx src/apps/jigsaw-strangers/catalogImages.test.ts src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
npm exec tsc -- -p tsconfig.json --noEmit
```

Manual smoke:

```sh
npm run jigsaw:catalog:difficulty
```

Then open the printed local URL and verify:

- images load
- difficulty buttons update `catalogImages.generated.ts`
- keyboard shortcuts work
- counts update
- auto-advance works
- clearing back to `uncategorized` works

Optional browser smoke:

```sh
npm run dev:jigsaw-strangers
```

Verify the public create flow can switch to explicit preset image selection and the picker shows difficulty sections.

## Implementation Notes

- Keep the Bun review tool a single file even if it contains embedded HTML/CSS/JS.
- Do not use dynamic TypeScript import/eval to read `catalogImages.generated.ts`; parse its JSON-shaped export.
- Keep the generated catalog as the source of truth for difficulty because the requested tool writes that file.
- Keep changes scoped to shared jigsaw catalog/picker code; `jigsaw-strangers` should mostly see this through re-exports and shared components.
- Avoid wiring the review server into normal build/test scripts. It is a manual maintenance tool.
