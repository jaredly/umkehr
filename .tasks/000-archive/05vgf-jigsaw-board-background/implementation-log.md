# Implementation Log: Jigsaw Board Background Toggle

## 2026-07-10

- Started implementation from `plan.md`.
- Confirmed current affected files:
  - `JigsawBoard.tsx` owns the viewport root, panning handlers, minimap, torus/Mobius surface, and sub-board dock.
  - `JigsawPanel.tsx` owns solo board-local UI state.
  - `JigsawStrangersPlaying.tsx` instantiates `JigsawBoard` directly and needs its own local background state.
  - `style.css` contains the current light board, torus, and sub-board surface backgrounds.
- Noted unrelated untracked task folders in `.tasks`; leaving them untouched.
- Phase 1 complete: added `JigsawBoardBackgroundMode` and optional controlled background-mode props to `JigsawBoard`.
- Phase 2 complete: added the top-right viewport button with sun/moon inline SVGs, action-oriented accessible labels, `aria-pressed`, and pointer-down propagation blocking to avoid starting board pan.
- Phase 3 complete: wired local, reset-on-remount background state through both `JigsawPanel` and `JigsawStrangersPlaying`.
- Phase 4 complete: refactored board, torus/Mobius, and sub-board surface backgrounds to CSS variables; added dark-mode overrides and responsive floating-button styles.
- Phase 5 complete: added `JigsawStrangersApp.test.tsx` assertions for the real background toggle, including accessible label changes, `aria-pressed`, and viewport class toggling.
- Validation: `npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` passed with 26 tests.
- Validation: `npm run build` passed. Non-blocking issue observed: the shell printed `Error connecting to agent: Operation not permitted` before the build, but TypeScript and Vite completed successfully.
- Local dev server started at `http://127.0.0.1:5173/` for manual review.
- Validation: `git diff --check` passed.
