# Implementation Log: Independent Jigsaw Board Creator

## Progress

- Started implementation from `.tasks/05t9x-independent-jigsaw-creator/plan.md`.
- Checked target files before editing; `JigsawBoardCreator.tsx`, `style.css`, `package.json`, and `README.md` had no local diffs.
- Phase 1: Added a `Download` button to `JigsawBoardCreator` preview output.
- Phase 1: Implemented SVG Blob/object-URL download with `jigsaw-board-${pieceCount}-pieces.svg` filenames.
- Phase 2: Added `jigsaw-board-creator.html` and a standalone React entry that renders the creator with stock image width/height controls.
- Phase 3: Added `vite.jigsaw-board-creator.config.ts`, package scripts, and a short README build note.
- Phase 4: Added shared CSS for text/number/color creator fields, preview footer/download button layout, and the standalone creator page wrapper.
- Phase 5: Added `JigsawBoardCreator.test.tsx` covering SVG preview rendering, piece-count metadata, download filename, SVG Blob type, URL cleanup, and disabled-state download availability.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.test.tsx` passed.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` passed.
- Verification: `pnpm build:jigsaw-board-creator` passed and produced `dist-jigsaw-board-creator`.
- Cleanup: Removed generated `examples/react-crdt/dist-jigsaw-board-creator` after verification so the build artifact is not left as an untracked source change.
- Dev server: Started `pnpm dev:jigsaw-board-creator --host 127.0.0.1 --port 5178`.
- Dev server: Verified `http://127.0.0.1:5178/jigsaw-board-creator.html` returns `200 OK`.
- Dev server: Stopped the local Vite server before finishing the follow-up work.
- Follow-up export change: Updated `jigsawBoardToSvg(...)` so exported SVGs now include `id="jigsaw-deduplicated-edges"` with one path per unique edge segment, alongside `id="jigsaw-pieces"` with one closed path per piece.
- Follow-up export change: Added SVG serializer tests for the new layer ids and the expected deduplicated edge count on a 4x3 square board.
- Follow-up export change: Updated the React download test to assert the downloaded SVG includes the deduplicated edge group.
- Follow-up verification: `npm exec vitest -- run src/jigsaw/index.test.ts` passed.
- Follow-up verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.test.tsx` passed.
- Follow-up verification: `pnpm build:jigsaw-board-creator` passed after the export-layer change.
- Cleanup: Removed generated `examples/react-crdt/dist-jigsaw-board-creator` after the follow-up build verification.
- Follow-up preview/export split: Added `layers` support to `jigsawBoardToSvg(...)`.
- Follow-up preview/export split: Changed `JigsawBoardCreator` so the realtime preview requests only the piece-path layer, avoiding deduplicated-edge calculation during live updates.
- Follow-up preview/export split: The download button now builds the default full SVG on click, so downloaded SVGs still include both `jigsaw-deduplicated-edges` and `jigsaw-pieces`.
- Follow-up tracking decision: Kept `/dist-*` ignored and left `dist-jigsaw-board-creator` untracked per project preference.
- Follow-up verification: `npm exec vitest -- run src/jigsaw/index.test.ts` passed after the preview/export split.
- Follow-up verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.test.tsx` passed after the preview/export split.
- Follow-up verification: `pnpm build:jigsaw-board-creator` passed after the preview/export split.
- Follow-up smarter dedup: Reworked the deduplicated SVG layer to walk neighboring piece pairs and emit one whole matching edge run from one side of each shared edge, instead of deduplicating every individual path command.
- Follow-up smarter dedup: Kept single-segment fallback output for unmatched boundary/topology edges.
- Follow-up smarter dedup: Added a tabbed-board test proving the deduplicated layer keeps tabbed shared edges as whole multi-cubic edge paths.
- Follow-up verification: `npm exec vitest -- run src/jigsaw/index.test.ts` passed after smarter dedup.
- Follow-up verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.test.tsx` passed after smarter dedup.
- Follow-up verification: `pnpm build:jigsaw-board-creator` passed after smarter dedup.
- Follow-up default tabs: Changed `defaultVoronoiJigsawBoardOptions()` and `defaultMonotileJigsawBoardOptions()` so new board creator settings start with tabs enabled.
- Follow-up default tabs: Removed the now-unnecessary Jigsaw Strangers create-form test click that previously turned tabs on.
- Follow-up default tabs: Updated title expectations for sessions created from default tabbed settings.
- Follow-up verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw examples/react-crdt/src/apps/jigsaw-strangers` passed after enabling tabs by default.
- Follow-up verification: `pnpm build:jigsaw-board-creator` passed after enabling tabs by default.
- Follow-up standalone controls: Removed the single-option `Image source` select from the standalone creator page; width and height controls remain.
- Follow-up verification: `pnpm build:jigsaw-board-creator` passed after removing the standalone image-source select.

## Issues / Workarounds / Bugs

- `pnpm build:jigsaw-board-creator` printed `Error connecting to agent: Operation not permitted` before running the script, but exited 0 and completed the TypeScript/Vite build. This appears to be an environment warning rather than a build failure.
- The first dev-server attempt used `pnpm dev:jigsaw-board-creator -- --host 127.0.0.1 --port 5178`, which passed the flags through as literal Vite arguments after `--`; Vite ignored them and tried `::1:5173`, then failed with `listen EPERM`. Retried as `pnpm dev:jigsaw-board-creator --host 127.0.0.1 --port 5178` with local-server approval and it started correctly.
- During cleanup, `dist-jigsaw-board-creator` briefly appeared as a tracked-artifact problem from the local index state. Per project preference, `/dist-*` is ignored and `dist-jigsaw-board-creator` is not tracked now.
