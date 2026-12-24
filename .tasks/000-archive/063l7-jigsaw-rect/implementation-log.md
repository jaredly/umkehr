# Implementation Log

## Phase 1: Core option and geometry

- Started adding optional Voronoi `shapesDown`; monotile options remain unchanged.
- Chosen semantics: an omitted value resolves to `shapesAcross`, as specified. This intentionally changes legacy non-square Voronoi defaults from square physical cells to equal horizontal/vertical shape counts.
- Geometry approach: build each fundamental lattice in logical coordinates, then scale x/y independently onto the board. Jitter uses the same logical-space transform, producing proportional elliptical jitter on rectangular cells.
- Tab suppression will use the smaller physical axis; drop-area normalization will use the product of the two resolved densities.
- Horizontal Mobius generation swaps resolved across/down counts before transposing.
- First core test run: typecheck passed; 15 fixture assertions failed because their omitted field now selected the required equal-axis fallback. No finite-geometry, neighbor-reciprocity, or coverage checks failed.
- Workaround for legacy-focused tests: the common test option factory now supplies the old aspect-derived down density explicitly. Dedicated tests omit the field to verify the new fallback and use unequal explicit axes to verify rectangular output.
- Core package verification after fixture migration: 48/48 tests pass.

## Phase 2: Creator and validation

- Added a Voronoi-only `Shapes down` slider. Absence displays the across value and remains absent when across changes; the first direct down change materializes the field and stops tracking.
- Added optional-field handling to document-init normalization and the SVG CLI validator; old payloads remain accepted.
- Added creator interaction coverage for linked and manually unlinked behavior, plus validation coverage for valid, zero, and non-finite values.
- Type switching intentionally clears explicit `shapesDown`: the monotile tagged-union member cannot carry the field, and switching back begins from the linked Voronoi default.
- Workspace issue: `react-jigsaw-app` resolves `@umkehr/jigsaw` declarations from generated `dist`, so its first typecheck saw the stale pre-change type. Rebuilding `@umkehr/jigsaw` synchronized declarations and resolved it.
- The first app test run then exposed 64 legacy fixture failures, all cascading from the shared test factory omitting the new field. The factory now explicitly derives the former square-cell down density from image aspect ratio. The genuine default-board expectation changes from 80 to 100 pieces because the default 10-across setting now links to 10-down.
- App package verification after fixture migration: typecheck passes and 177/177 tests pass.

## Phase 3: Downstream sizing and verification

- Updated jigsaw-with-strangers target-size selection to search both densities around the image aspect ratio. It returns explicit across/down values because these are automatically selected rather than user-linked controls.
- The fast exact-count path now uses `ceil(shapesAcross) * ceil(shapesDown)` for margin-free plane square Voronoi boards; other board types still use real generation.
- Updated exact-grid test constructors in the strangers app to supply their intended row counts explicitly.
- Downstream test issue: the app also resolves runtime code from generated `react-jigsaw-app/dist`; rebuilding that package was required before its validator preserved `shapesDown` in session settings.
- After rebuilding, only intentional expectation changes remained: untouched 10-across defaults are now 100 pieces, and the two-axis medium preset finds exactly 80 pieces on a square image instead of the previous 81.
- Added standalone Playwright coverage for linked then unlinked sliders. The first run failed because directly assigning a range input's DOM value bypassed React's controlled-input tracker; the test helper now uses native keyboard steps, matching existing E2E practice.
- Standalone creator Playwright verification passes after the helper correction.
- Cleanup issue: running `oxfmt` on legacy files reformatted unrelated code, so those task-owned files were restored and the functional patches reapplied without formatting churn. The verification command also refreshed `pnpm-lock.yaml` while a separate concurrent workspace rename was present; that lockfile change is unrelated to this task and was left intact.

## Final verification

- `@umkehr/jigsaw`: 48/48 tests pass.
- `@umkehr/react-jigsaw-app`: 177/177 tests pass.
- `@umkehr/app-jigsaw-with-strangers`: 111/111 tests pass.
- Repository package typechecks pass.
- Repository example typechecks pass.
- Standalone jigsaw creator Playwright test passes in Chromium.
