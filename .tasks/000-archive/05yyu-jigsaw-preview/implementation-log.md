# Implementation Log

## 2026-07-13

- Started implementation from `plan.md`.
- Confirmed current state: `JigsawApp` updates catalog `imageSize` inline, while `JigsawStrangersCreate` only stores the selected catalog id and chooses random catalog images at submit time.
- Noted margin drift risk: catalog preview sizing used processed image dimensions directly, while final artifact generation derives content dimensions after applying margin rules.
- Phase 1 progress: exported final artifact content-size and Mobius-orientation helpers, then added shared catalog/stock board-option helpers.
- Phase 2 progress: local jigsaw creator now uses the shared helpers for catalog and stock transitions, and reapplies catalog sizing after board option changes.
- Phase 3 progress: jigsaw-strangers now tracks a hidden stable random catalog image, uses shared sizing for catalog/random/stock transitions, and submits the same random catalog image used for preview sizing.
- Phase 4/5 progress: added helper tests for catalog-vs-final artifact sizing, Mobius orientation, stock resets, preview SVG rerender dimensions, and public create preset preview dimensions.
- Coverage note: did not add a full public random-catalog submit test because that path invokes catalog fetch/image/canvas processing; deterministic preview coverage plus code-path review covers the selected-id stability without introducing network/image mocks.
- Issue found: `useRef(randomPuzzleCatalogImage())` would keep the stored random image stable but still evaluate the random picker on every render. Changed it to lazy ref initialization so the hidden random preset is selected only once per create form.
- Verification passed:
  - `npm exec vitest -- run src/apps/jigsaw/JigsawBoardCreator.test.tsx -t "updates the preview SVG dimensions"`
  - `npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts -t "resolves catalog image options|updates Mobius catalog orientation|resets stock image options"`
  - `npm exec vitest -- run src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx -t "hidden random preset dimensions|selected preset changes"`
  - `npm run build:jigsaw-strangers`
- Broader-suite caveat: running the full focused set also hit unrelated existing/stale failures where tests expect 12-piece default jigsaw-strangers games while the current default board generation reports 80-piece games. The build and task-specific regression tests pass.
