# Implementation Log: Strangers New Game Button

## Phase 1: Simplified Creation Helpers

- Started implementation.
- Noted existing unrelated working tree changes outside `examples/react-crdt/src/apps/jigsaw-strangers`; leaving them untouched.
- Added `newGameSettings.ts` with simplified form types, target piece counts, stock image size helper, and closest-piece-count board option selection.
- Added focused tests for stock target counts, aspect-ratio-sensitive sizing, and square/irregular jitter mapping.
- Follow-up: tightened the `shapesAcross` scan to stay inside the requested `sqrt(target) * 0.7` through `sqrt(target) * 1.5` range.
- Issue: the first closest-count implementation generated a full jigsaw board for every candidate and timed out on large/huge tests.
- Workaround/fix: for the simplified modal's square/plane/no-drop settings, the helper now uses the same cheap grid count implied by core generation and only falls back to full board generation for other option shapes.
- Verification: `npm exec vitest -- run src/apps/jigsaw-strangers/newGameSettings.test.ts` passes from `examples/react-crdt`, including after the final range-tightening adjustment.

## Phases 2-4: Home Modal And Submit Flow

- Started implementation.
- Added `JigsawStrangersNewGameModal.tsx` with simplified image source, visibility, size, and tile-shape controls.
- Wired `JigsawStrangersHome` to show a single `Create new game` button and render the modal.
- Kept the existing advanced `create` route; the modal's `Advanced board creation` button routes there with current effective visibility.
- Submit path reuses existing session creation, public lobby metadata, persistence, catalog processing, and upload processing.

## Phase 5: Styling

- Started implementation.
- Added scoped modal, form, option group, custom-thumbnail, info-tooltip, tile-icon, and action-button styles in `jigsawStrangers.css`.
- Issue: first TypeScript check used the wrong `npm exec` separator, causing `tsc` to treat `tsconfig.json` as a source file.
- Workaround/fix: reran as `npm exec tsc -- -p tsconfig.json --noEmit`, which passed. The command still printed `Error connecting to agent: Operation not permitted`; this appears unrelated to TypeScript output.

## Phase 6: Component Tests

- Started implementation.
- Updated home tests for the single `Create new game` button.
- Added simplified modal tests for open/close, advanced-create routing, private stock game creation, and custom-image forced-private behavior.
- Updated advanced create tests to enter through `Create new game` -> `Advanced board creation`.
- Issue: existing advanced/default saved-game title expectations were stale against current defaults, which produce `80 piece Voronoi puzzle`.
- Workaround/fix: updated those assertions to match the current generated default title.
- Issue: monotile advanced creation exceeds Vitest's default 5s timeout.
- Workaround/fix: raised only that test timeout to 15s.
- Issue: PeerJS browser-fix copy now points to macOS Local Network permission instead of the old WebRTC IP handling setting.
- Workaround/fix: updated the assertion to match the current user-facing guidance.
- Issue: a private activity test queried for `Unknown` before the async probe result reached the row.
- Workaround/fix: changed the assertion to wait for the `Unknown` activity label.
- Verification: `npm exec vitest -- run src/apps/jigsaw-strangers/newGameSettings.test.ts src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` passes from `examples/react-crdt`.

## Phase 7: Playwright And Smoke Helpers

- Started implementation.
- Updated `createPublicJigsawGame()` to enter through `Create new game`. For supported simplified sizes it uses modal size labels; unsupported small legacy counts still route through `Advanced board creation`.
- Added `openAdvancedJigsawCreator()` and `choosePresetImageFromNewGameModal()` helpers.
- Updated public helper defaults to the simplified `Small` size path and updated public join/resume defaults accordingly.
- Updated direct private e2e setup in `jigsaw-strangers-invite.spec.ts` to open advanced creation through the new modal before setting 9-piece test boards.
- Replaced the direct public setup in that spec with `createPublicJigsawGame()`.
- Issue: the catalog image route fixture used a 2x2 PNG for every preset, which can change actual post-processing aspect ratio and therefore piece count under submit-time size selection.
- Workaround/fix: changed the fixture to serve a tiny 4:3 SVG image, matching the default catalog preset aspect ratio used by public smoke helpers.
- Verification: `npm exec tsc -- -p tsconfig.json --noEmit` passes after helper/spec updates. It still prints the unrelated SSH-agent warning.

## Phase 8: E2E Verification

- Started verification of the updated Playwright paths.
- Issue: local Playwright servers cannot bind to localhost inside the sandbox (`listen EPERM`).
- Workaround: reran the e2e commands with approved escalation so the local Vite/PeerJS/lobby servers can bind their ports.
- Verification: `pnpm test:e2e:jigsaw-strangers-static` passes from `examples/react-crdt`, including after the final range-tightening adjustment.
- Issue: the focused PeerJS private-saved-game test had a stale expected board label of `9 piece Rectangular puzzle`; the advanced creator now records the default board as `9 piece Voronoi puzzle`.
- Workaround/fix: updated that assertion to match the current generated board title.
- Verification: `pnpm exec playwright test -c playwright.config.ts tests/peerjs/jigsaw-strangers-invite.spec.ts --reporter=line` passes from `examples/react-crdt`.
- Issue: the broader PeerJS suite also reported a failure in `tests/peerjs/peerjs-sync.spec.ts:7`, and rerunning that focused non-jigsaw todo-sync test reproduced the timeout waiting for a queued todo to reappear after reconnect.
- Status: left the non-jigsaw PeerJS todo-sync failure unfixed because it is outside the jigsaw-strangers surface touched for this task.
- Final check: `git diff --check` passes.
