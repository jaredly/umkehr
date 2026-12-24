# Implementation Log: Wikimedia Catalog Image Difficulty

## 2026-07-10

- Started from `.tasks/05vle-stock-difficulty/plan.md`.
- Noted the worktree already contains unrelated modified jigsaw files and `examples/react-crdt/src/style.css`; edits here should stay scoped and avoid reverting existing changes.
- Phase 1: added shared catalog difficulty types/constants, validation, grouping helper, and jigsaw-strangers re-exports.
- Issue: after Phase 1 the generated catalog is expected to fail typecheck until every generated entry has a `difficulty` field.
- Phase 2: updated the Wikimedia generator to parse the previous generated catalog, preserve valid difficulty by id/source URL, and default new images to `uncategorized`.
- Phase 3: added `examples/react-crdt/scripts/categorize-wikimedia-difficulty.ts`, a single-file localhost Bun review server with embedded UI and serialized writes.
- Phase 4: mechanically seeded all 98 current generated catalog entries with `difficulty: "uncategorized"`.
- Phase 5: updated the shared preset picker to render difficulty section headers, and added scoped picker-modal CSS.
- Phase 6: updated catalog, generator-helper, picker, and jigsaw-strangers compatibility tests for difficulty metadata and grouping.
- Verification:
  - `npm exec vitest -- run src/apps/jigsaw/catalogImages.test.ts src/apps/jigsaw/wikimediaCatalogGenerator.test.ts src/apps/jigsaw/JigsawPresetImagePicker.test.tsx src/apps/jigsaw-strangers/catalogImages.test.ts src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` passed: 5 files, 48 tests.
  - `npm exec tsc -- -p tsconfig.json --noEmit` passed in `examples/react-crdt`; it still printed the existing `Error connecting to agent: Operation not permitted` line.
  - `git diff --check` passed for the touched task/catalog/picker/script/style files.
- Review-server smoke:
  - `npm run jigsaw:catalog:difficulty` failed in the sandbox with `EADDRINUSE` on ports `18889`, `18989`, and `0`.
  - Workaround: ran `PORT=0 npm run jigsaw:catalog:difficulty` outside the sandbox with approval. The server started at `http://127.0.0.1:54194/`.
  - `curl -s http://127.0.0.1:54194/api/catalog` returned 98 images and counts `{total: 98, easy: 0, medium: 0, hard: 0, uncategorized: 98}`.
  - Started the server again at `http://127.0.0.1:54492/` and POSTed `{id: "alter-stern-in-siegershausen", difficulty: "uncategorized"}` to `/api/difficulty`; it returned HTTP 200 with the same counts.
  - Stopped both smoke-test server sessions with Ctrl-C.
