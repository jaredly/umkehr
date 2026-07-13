# Implementation Log: Shared Jigsaw Sub-Boards

## 2026-07-08

- Started from the existing jigsaw schema/layout/board code. Found unrelated block-editor changes in the worktree and left them untouched.
- Phase 1/2 work in progress: added the shared sub-board schema shape, bumped the jigsaw app schema version to 2, and added state helpers for sub-board sorting/position validation.
- Layout/projection work in progress: stale deleted-sub-board positions are now filtered out before anchor selection, and valid sub-board pieces are routed into sub-board render/snap maps instead of the main minimap.
- Phase 3 complete: drag/drop now uses identity-carrying placement targets for main board, torus/Mobius surface, outer space, and specific sub-board panels. Sub-board snapping uses only the active target board; main-board drops use main-board snap maps.
- Phase 4/5 complete: added local open/height state in both jigsaw hosts, shared create/rename/delete commands, collapsed tabs with counts, one/two open panel rendering, panel-local piece rendering, and a top resize handle.
- Phase 6 complete: added dock, panel, tab, resize, responsive, minimap-inset, and jigsaw-strangers z-index styles.
- Phase 7 partial: added focused model tests for schema validation, helper sorting, valid/stale sub-board layout, projection routing, minimap exclusion, sub-board snap isolation, main-board snap after leaving a sub-board, and clue exclusion. Component-level drag/drop tests were not added; the existing board test harness does not directly expose the pointer-capture workflow.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts` passes (136 tests).
- Verification issue: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers` fails in `JigsawStrangersApp.test.tsx` because the existing test expects `12 piece Rectangular puzzle`, while the app renders `12 piece Voronoi puzzle` after the test sets jitter to `0.18`. I did not change that unrelated expectation.
- Verification issue: `npm run build:jigsaw-strangers` reaches TypeScript and then fails on unrelated dirty block-editor changes: missing `PollVote` and `pollMetaWithChoiceMode` in `src/block-editor/BlockRichTextEditor.tsx`.
- Follow-up fix: sub-board pieces were still visible on non-surface main boards because `JigsawBoard` rendered `projection.render.all`. Split the board renderer to use a main-board-only projected map while keeping `render.all` for drag bookkeeping.
- Follow-up fix: sub-board rename input was effectively blocking spaces because the controlled `onChange` path trimmed the value before dispatching it. Removed the trim so names preserve typed spaces.
