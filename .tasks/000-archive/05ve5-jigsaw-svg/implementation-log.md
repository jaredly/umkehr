# Implementation Log: SVG Jigsaw Renderer

## 2026-07-10

- Started implementation against the current dirty worktree. Noted existing jigsaw changes outside this task, including sub-board viewport gestures and board background toggling; the SVG work will preserve those paths.
- Scope follows the inline research decisions: full SVG piece renderer, shared image atlases, per-piece dark borders, consistent screen-width stroke, and mask-based pointer hit testing.
- Workaround/decision: atlas canvases will use logical source pixels rather than the existing per-piece high-DPI backing scale. A high-DPI `3 x 3` torus atlas would be too large for bigger custom images.
- Implemented the first full renderer pass in `JigsawBoard.tsx`: shared atlas hook, SVG piece renderer, per-piece dark border, and pointer-down moved to an SVG hit path. Kept solved preview rendering unchanged.
- `npm exec tsc` and the local `tsc` binary both printed a shell-level `Error connecting to agent: Operation not permitted` warning under the login shell, so reran the local compiler with shell startup disabled. TypeScript passed.
- Test issue encountered: the shared document helper still looked for an old `Number of pieces` select, while the current jigsaw creation UI uses a `Shapes across` slider. Added a backward-compatible helper fallback that maps requested smoke piece counts to slider values.
- Test issue encountered: several jigsaw smoke assertions expected pre-`tabbed` title text. Loosened those assertions to match the current generated title format while keeping the piece count/surface checks.
- Test issue encountered: the Mobius paired-piece smoke test checked that piece 23 did not exist anywhere, but the current board can stage it outside the Mobius viewport. Narrowed the pre-pan assertion to the Mobius viewport, matching the post-pan assertion already used by the test.
- Test issue encountered: the same Mobius smoke test hard-coded the old visible side of a pair. In the current default board, piece 23 is initially staged and piece 8 is the mate revealed by panning. Updated the test constants while preserving the same behavior check.
- Bug/workaround: mask-based pointer hit testing made the old test helper's bounding-box-center drag unreliable, because piece centers can land on transparent mask holes. Updated the helper to sample for a hit-testable point inside the piece before dragging.
- Final validation passed: `./node_modules/.bin/tsc -p tsconfig.json --noEmit`, `npm exec vitest -- src/apps/jigsaw` (233 tests), and `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts` (8 tests).
- Follow-up atlas refinement: replaced full repeated atlas tiling with high-DPI logical atlases plus a small wrap margin derived from actual piece sample bounds. Torus now draws one surface plus margin; Mobius draws the canonical two-period image plus margin and folds rendered periods modulo two. The backing scale is capped by canvas edge and area limits to avoid very large custom-image canvases.
- Validation after atlas refinement passed: `./node_modules/.bin/tsc -p tsconfig.json --noEmit`, `npm exec vitest -- src/apps/jigsaw` (233 tests), and `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts` (8 tests).
