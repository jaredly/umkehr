# Implementation Log

## 2026-07-13

- Implemented jump-to-subboard flight overlays for doubletap and command-click jumps.
- Extended jump targeting so open subboard surfaces still win, and collapsed subboard pills are eligible only when no subboards are open.
- Collapsed-board jumps now choose the closest visible pill, move the piece into that subboard, animate the piece to the pill, and leave the board collapsed.
- Added smoke coverage for open-surface jump animation and closest collapsed-pill targeting.
- Issue encountered: converting live `DOMRect` use to snapshot screen rects initially left `right`/`bottom` references in the distance helper; fixed by deriving them from `left/top/width/height`.
- Verification: `npm exec tsc -- -p tsconfig.json --noEmit` passed. It printed a local SSH-agent warning before TypeScript output.
- Verification: `npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts --grep "open sub-board|nearest open sub-board|collapsed sub-board"` passed 5 tests.
- Verification: `git diff --check` passed.
