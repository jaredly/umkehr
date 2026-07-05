# Plan M1.3 Log

## 2026-07-05

- Read the M1.3 plan and the current M1.2 jigsaw-strangers implementation.
- Confirmed the existing focused tests passed before changes:
  - `privateGame.test.ts`
  - `JigsawStrangersApp.test.tsx`
- Added `privateGamePersistence.ts` with:
  - IndexedDB database `umkehr:jigsaw-strangers` version `1`.
  - `games` store keyed by `gameId`.
  - `artifacts` store keyed by `${gameId}:${artifactId}`, with a `gameId` index.
  - Public save/list/load/delete helpers.
  - schema version/fingerprint, history, settings, manifest, and artifact consistency validation.
  - a small injectable test driver seam, retained for direct test control if needed.
- Wired the create flow to save sessions before routing to `playing`, with disabled controls and save/error status while persistence is pending.
- Replaced the saved-games placeholder with loading, empty, error, and populated states, plus resume and delete actions.
- Added startup behavior that checks saved games only for the initial no-invite home route; valid invite URLs still route directly to joining.
- Added focused persistence tests for save/list/load/delete, custom image artifacts, invalid kind/schema records, missing artifacts, and no artifact regeneration on save.
- Expanded app tests to cover saved-games navigation, created-game persistence, resume, delete, startup redirect, and invite precedence.
- Verification:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` passed: 3 files, 24 tests.
  - `npm run build:jigsaw-strangers` passed from `examples/react-crdt`.
- Issue noted: `npm run build:jigsaw-strangers` prints `Error connecting to agent: Operation not permitted` before the npm script output in this sandbox, but TypeScript and Vite complete successfully.

## Follow-up: fake-indexeddb

- Installed `fake-indexeddb` as a dev dependency in `examples/react-crdt`.
- Switched the persistence and app tests to run against the real `idb`/IndexedDB implementation using `fake-indexeddb`, instead of the temporary in-memory driver.
- Added `testIndexedDb.ts` to install the fake IndexedDB globals required by `idb`.
- Added `resetPrivateGamePersistenceForTests()` to close the cached IndexedDB connection and delete the test database between cases.
- Verification after the switch:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` passed: 3 files, 24 tests.
  - `npm run build:jigsaw-strangers` passed from `examples/react-crdt`.
