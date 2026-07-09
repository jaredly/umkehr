# Implementation Log: Jigsaw Strangers Lobby Server Hardening

## 2026-07-09

- Started implementation from `plan.md`.
- Scope note: unrelated block-editor worktree changes were already present and are intentionally left untouched.
- Implemented the core lobby server hardening path:
  - loopback host default and explicit dev CORS opt-in;
  - configurable trusted proxy behavior for forwarded IPs;
  - process-local protocol rate limiter;
  - JSON content-type and origin checks for mutating requests;
  - byte-counted body limit;
  - stricter id/metadata validation;
  - removal of public `/archive`;
  - admission-token table with hashed tokens;
  - token-gated `/peers` and `/resume`;
  - automatic stale-game archive after more than 2 minutes without active peers;
  - 30 minute retention cleanup and SQLite indexes/busy timeout.
- Extended jigsaw-strangers mesh metadata with `publicLobbyAdmissionToken` and started wiring create/join/resume/heartbeat calls through it.
- Verification: `bun test src/store.bun.test.ts src/protocol.bun.test.ts` passes in `examples/jigsaw-strangers-lobby`.
- Note: Bun prints `Error connecting to agent: Operation not permitted` before commands in this sandbox, but the test process completed normally.
- Completed client/test/docs follow-through:
  - updated public lobby client response types and validators for admission tokens;
  - removed the browser client `archiveGame` API;
  - persisted public admission tokens in jigsaw-strangers mesh metadata;
  - included tokens in public join heartbeat, public resume, and ongoing heartbeat calls;
  - updated local Playwright lobby helper to opt into dev CORS explicitly;
  - adjusted the public smoke that called `/archive` to assert the endpoint is unavailable;
  - rewrote the lobby README around the hardened Caddy/loopback deployment shape and current API.
- Verification:
  - `bun test src/store.bun.test.ts src/protocol.bun.test.ts` passes in `examples/jigsaw-strangers-lobby`.
  - `bun run typecheck` passes in `examples/jigsaw-strangers-lobby`.
  - `npm exec tsc -- -p tsconfig.json --noEmit` passes in `examples/react-crdt`.
  - `npm exec vitest -- run src/apps/jigsaw-strangers/publicLobbyClient.test.ts src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx src/apps/jigsaw-strangers/privateGamePersistence.test.ts` passes in `examples/react-crdt`.
- Issues/workarounds:
  - The sandbox prints `Error connecting to agent: Operation not permitted` before Bun commands, and the React Vitest command prints local SSH identity messages. These did not affect exit status.
  - I did not run the full Playwright peer smoke suite; the affected spec/helper were updated, but browser-level verification remains a useful follow-up before publishing.
  - Existing saved public games without `publicLobbyAdmissionToken` now skip lobby resume and fall back to saved local peers, so old saved games remain playable but cannot heartbeat into the public lobby without rejoining.
