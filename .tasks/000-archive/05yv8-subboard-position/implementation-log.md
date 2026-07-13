# Implementation Log: Draggable Jigsaw Sub-board Positions

## Progress

- Started implementation from `plan.md`.
- Audited current worktree: only untracked task directories were present before code edits.
- Confirmed implementation touches the local-only sub-board UI state in `JigsawBoard.tsx`, CSS in `style.css`, the jigsaw strangers test mock, and jigsaw solo smoke tests.
- Phase 1/2 in progress: added local `JigsawSubBoardFrame`/`JigsawSubBoardSnap` types, frame geometry helpers, v3 localStorage persistence, and v2 placement migration.
- Updated the jigsaw strangers test mock from `placements` to `frames`.
- Phase 3/4/5/6 implementation pass: replaced placement-group rendering with absolute panel/pill overlays, removed the placement dropdown, added header drag grips, made closed pills draggable, switched resize to snap-aware handles, and added dynamic minimap/FAB corner avoidance.
- `npm run build` passes after the core implementation.
- Phase 7 test update: converted jigsaw sub-board smoke coverage from placement-menu selection to header/pill drag helpers and `data-sub-board-snap`.
- Final verification:
  - `npm run build` passes.
  - `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts` passes: 13 tests.

## Issues / Notes

- The current code is tightly coupled to the six-placement model, including persistence, render grouping, resize handles, minimap offset, and smoke tests. The migration needs to be broad rather than isolated to the dropdown.
- Storage migration keeps old top/bottom center placements by mapping them to top-left/bottom-left per the task decision. Migrated snap frames use placeholder `x/y` values because snapped positions are derived from the measured viewport at render time.
- Avoidance currently chooses the first clear corner for minimap/FAB placement and falls back to the preferred corner if all corners are occupied. This is simpler than edge-sliding, but still keeps controls clear in the common cases.
- The shell printed `Error connecting to agent: Operation not permitted` before npm output in this environment, but the build itself completed successfully.
- First Playwright run found a real resize bug: separate `setDimensions` and `setFrame` calls raced through a non-functional parent updater, so the frame update overwrote dimension changes. Fixed by combining dimensions and frame into one local-state update.
- The nearest-sub-board smoke test previously assumed a hit-testable piece would be closer to the top-right panel. With draggable panels that assumption is brittle, so the test now computes the expected nearest panel from the selected piece.
- The default second-panel test now checks that a new panel does not spawn at the exact same frame. It does not require zero overlap, because large resized panels can legitimately overlap on shorter viewports.
