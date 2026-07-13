# Implementation Log

## 2026-07-12

- Started implementation. Scope is the jigsaw doubletap-to-sub-board behavior from `plan.md`.
- Noted existing untracked task directory `.tasks/05xxh-no-inner-lines/`; leaving it untouched.
- Phase 1 complete: added `findNonOverlappingComponentPlacement(...)` in `jigsaw.ts` with bounding-rect collision checks for whole components.
- Added jigsaw unit coverage for preferred placement, collision displacement, multiple occupied placements, and multi-piece component placement.
- Verification: `npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts` passed.
- Implemented doubletap tracking in `JigsawBoard.tsx` using completed pointer taps, then wired a jump command that targets the visually nearest mounted open sub-board.
- Added Playwright coverage for basic main-board jump/no-overlap, nearest-sub-board targeting, and torus surface pieces.
- Issue encountered: the initial nearest-target test looked for a piece closer to bottom-left than top-right, but the generated visible pieces were not in that region. Adjusted the setup so top-right is the non-recent target and selected a piece closer to it.
- Issue encountered: torus piece hit testing sampled only the bounding-box center, which can be transparent for shaped pieces. Updated the helper to sample multiple points inside the piece box.
- Verification: `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts` passed.
- Verification: `npm exec tsc -- -p tsconfig.json --noEmit` completed successfully. The shell printed an SSH-agent warning, but TypeScript reported no errors.
- Verification: `git diff --check` passed.
- Follow-up: added command-click (`metaKey`) as an immediate jump shortcut using the same `jumpPieceToNearestOpenSubBoard(...)` path as doubletap.
- Extended the smoke test to command-click a third piece into the sub-board and assert it does not overlap the doubletapped pieces.
- Verification after command-click change: `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts` passed.
- Verification after command-click change: `npm exec tsc -- -p tsconfig.json --noEmit` completed successfully with the same SSH-agent warning and no compiler errors.
- Verification after command-click change: `git diff --check` passed.
