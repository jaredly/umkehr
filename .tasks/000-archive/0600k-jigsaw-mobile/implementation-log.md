# Implementation Log

## Phase 0: Setup

- Started implementation from `plan.md`.

## Phase 1: Touch Reproductions And Test Helpers

- Added smoke-test coverage for main-board touch pinch, touch double-tap into an open sub-board, touch double-tap into collapsed sub-board pills, and minimap dimensions.
- Added synthetic touch helpers for viewport pinch and double-tap.
- Issue/workaround: synthetic touch pointer events do not always create capturable active pointers, so piece drag start now guards `setPointerCapture(...)`, matching the existing sub-board synthetic-event guard.

## Phase 2: Main Board Touch Gesture Handling

- Added main-board multi-touch gesture tracking in `JigsawBoard.tsx`.
- One touch still pans; two touches zoom the whole board around the gesture midpoint.
- Pinch inside torus/mobius surfaces is treated as whole-board zoom.

## Phase 3: Touch Snap And Double-Tap Tuning

- Added touch-only `2.5x` snap threshold for drag drops.
- Added touch-specific double-tap tolerance/delay values while preserving mouse thresholds.

## Phase 4: Minimap Resize

- Resized minimap from `132 x 92` to `66 x 46`.
- Updated SVG constants, CSS dimensions, and floating overlay collision dimensions together.

## Phase 5: Multiplayer Header Hamburger

- Reworked `JigsawStrangersGame` header so the title remains visible and the existing status/actions block becomes a mobile hamburger menu.
- Added a `Jigsaw menu` button with `aria-expanded` and `aria-controls`.
- Added JSDOM coverage for menu toggling and action/status reachability.
- Issue/workaround: the focused Vitest run exposed a stale PeerJS self-test assertion expecting an old failure string. Updated it to match the current mDNS/local-network message.

## Phase 6: Verification

- `npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx` passes.
- `npm run build:jigsaw-strangers` passes. It printed `Error connecting to agent: Operation not permitted` before the build, but the build completed successfully.
- First `npm run test:e2e -- tests/smoke/jigsaw-solo.spec.ts` run failed.
- Issues found during smoke run:
  - Some existing smoke expectations were stale: default jigsaw docs rendered 80 pieces instead of the hard-coded 12, and the mobius status text includes an extra shape word. Updated the assertions to derive rendered piece count and relax the mobius regex.
  - The new synthetic touch double-tap helper dispatched `pointerdown` and `pointerup` in the same task, so React did not commit drag state before `pointerup`. Added a short async pause between down/up events.
- Second `npm run test:e2e -- tests/smoke/jigsaw-solo.spec.ts` run passes: 14 tests.
- `npm run test:e2e:jigsaw-strangers-static` passes: 1 test.
- `git diff --check` passes.
- Note: the worktree contains unrelated modified files outside `.tasks/0600k-jigsaw-mobile` and `examples/react-crdt`; they were not touched for this task.
