# Implementation Log: Jigsaw Strangers UI Consolidation

## Progress

- Started implementation from `plan.md`.
- Phase 1 completed:
  - Removed old setup/discovery route variants from `JigsawStrangersRoute`.
  - Removed the startup redirect from home to saved games.
  - Moved the public lobby client/test override to `publicLobbyClientForApp.ts`.
- Phase 2 completed:
  - Replaced the static home action panel with a data-backed home that loads public lobby games and saved local games independently.
  - Added active/inactive sections, duplicate merge by `gameId`, `Resume`, `Join`, `Delete`, and `Clear local data` actions.
- Phase 3 completed:
  - Added stateful public/private toggle to the create screen.
  - Public create now allows stock colors, preset images, and random preset while keeping random preset as default.
  - Added confirmation dialog for switching a private uploaded-image setup to public.
- Phase 4 completed:
  - Join/resume/error recovery paths now route to home.
  - Removed the standalone public lobby and saved games components.
- Phase 5/6 completed:
  - Updated component tests for active/inactive home sections, duplicate merge behavior, and create toggle behavior.
  - Updated Playwright jigsaw helper and public invite spec to use the home active-game list instead of the old public lobby screen.
- Validation:
  - `npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx` passed: 38 tests.
  - `npm run build:jigsaw-strangers` passed.
  - `npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-invite.spec.ts tests/peerjs/jigsaw-strangers-public-smoke.spec.ts` failed broadly across PeerJS connection tests.
  - `npm run test:e2e:jigsaw-strangers-static` passed.
  - `npm exec -- playwright test -c playwright.config.ts tests/peerjs/jigsaw-strangers-invite.spec.ts tests/peerjs/jigsaw-strangers-public-smoke.spec.ts` failed 8 guest-join cases and passed the host-only public refresh case.

## Issues / Workarounds / Bugs

- Active games currently mean "listed in the public lobby." There is no separate signal that a private saved game has active peers, so private saved games without a public lobby row remain in the inactive saved section.
- First focused test run exposed a bug in active-row busy-state checks: a public-only row compared `null?.gameId` with `undefined`, then tried to read `busyGame.action`. Fixed by requiring both `busyGame` and `savedGame` before checking the action.
- The PeerJS E2E validation command failed in generic PeerJS tests as well as jigsaw-strangers tests. The jigsaw public-home selector changes worked far enough to find an active public row and click `Join`; failures then timed out waiting for peer mesh connection/readiness (`Joined by invite`, `Joined public game`, or `jigsaw-viewport`). This looks like a PeerServer/mesh environment failure rather than a route/UI selector regression.
- The jigsaw-only PeerJS run showed the same pattern: private guests stayed at `Connecting to peer`, and public guests stayed at `Waiting for public puzzle snapshot`. The host-only public refresh test passed, and static public creation passed.
- `npm run build:jigsaw-strangers` printed `Error connecting to agent: Operation not permitted` before npm output, but TypeScript and Vite completed successfully.
- After starting a local PeerJS server, checked `http://127.0.0.1:9000/peerjs/peerjs/id?key=peerjs`: it returned `200` and a peer id. The root-path endpoint `http://127.0.0.1:9000/peerjs/id?key=peerjs` returned `404`, confirming the server is on the expected `/peerjs` path. Rerunning the jigsaw PeerJS specs still failed at guest join readiness.
