# Implementation Log

## Phase 0: Setup

- Started from the existing shared-height subboard implementation.
- Noted unrelated untracked task directory: `.tasks/05x2n-shuffle-margin/`.
- Scope for code changes is expected to stay in `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`, `examples/react-crdt/src/style.css`, and `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`.

## Phases 1-4: Dimension State, Persistence, Updaters, And Render

- Added per-subboard `dimensions` local state with width/height defaults and clamping.
- Replaced the shared height updater with an id-scoped dimension updater.
- Seed dimensions when opening a subboard and clean up dimensions for deleted subboards.
- Bumped subboard UI persistence to version 2 and now store parsed/clamped dimensions.
- Moved `--jigsaw-sub-board-width` and `--jigsaw-sub-board-height` onto each expanded panel.
- Kept a legacy shared `height` fallback in `subBoardDimensionsFor(...)` so older in-memory/mock state does not crash.

## Phases 5-6: Corner Resize Handle And CSS

- Replaced the height-only separator with a single corner resize button per panel.
- Resize pointer movement now updates width and height together, with sign based on placement/corner.
- Updated panel CSS to consume per-panel width/height and adjusted minimap offset to use a dynamic bottom-right inset.

## Phase 7: Smoke Test Updates

- Extended `tests/smoke/jigsaw-solo.spec.ts` to drag the new `Resize sub-board` handle.
- Added coverage for bottom-left width/height growth and shrink.
- Added coverage that dimensions survive close/reopen in the same session.
- Added coverage for top-right resize direction and persisted dimensions after reload.

## Verification Notes

- `npm exec vitest -- run src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx` passed.
- `npm exec vitest -- run src/apps/jigsaw` currently fails in `src/apps/jigsaw-strangers/privateGamePersistence.test.ts` because saved game summaries include a received `completionPercent: 0` field that the existing expectations omit. This appears unrelated to the subboard resize changes.
- `npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts src/apps/jigsaw/JigsawBoardCreator.test.tsx src/apps/jigsaw/JigsawPresetImagePicker.test.tsx src/apps/jigsaw/JigsawCompletionCelebration.test.tsx src/apps/jigsaw/catalogImages.test.ts src/apps/jigsaw/wikimediaCatalogGenerator.test.ts` passed: 160 tests.
- `npm run test:e2e:smoke -- tests/smoke/jigsaw-solo.spec.ts` passed: 22 tests, including the updated subboard resize smoke path.
- `npm run build:jigsaw-strangers` passed.

## Issues And Workarounds

- The broad `src/apps/jigsaw` Vitest selector also picked up `src/apps/jigsaw-strangers/privateGamePersistence.test.ts`; that file has unrelated expectations missing `completionPercent: 0`. Used narrower jigsaw test file selection for resize-related verification.
- Kept a legacy optional `height` fallback in local state handling to avoid crashing older mocks or already-mounted in-memory state during the shape transition.
