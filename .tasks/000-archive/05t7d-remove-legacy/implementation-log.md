# Implementation Log: Remove Jigsaw Legacy Board Options

## Phase 1: Core Jigsaw API Cleanup

- Started with the reusable `src/jigsaw` API.
- Issue found: `JigsawVoronoiBoardOptions` still carried an optional `grid` field, which preserves grid-based generation even after removing `JigsawLegacyBoardOptions`. Treating that as part of the legacy surface and removing it with the core cleanup.
- Removed core legacy exports and resolver paths from `src/jigsaw/types.ts`, `src/jigsaw/generate.ts`, and `src/jigsaw/index.ts`.
- Deleted the dedicated rectangular generator and grid/piece-count helpers from the core package. Kept generated board `grid` metadata because gameplay and SVG/layout code still consume it.

## Phase 2: CLI Validation And Docs

- Starting CLI validation now that `generateJigsawBoard(...)` only accepts explicit `JigsawBoardOptions`.
- Added runtime validation to `src/jigsaw/jigsaw-board-svg.ts`, so malformed JSON and old `pieceCount`-style inputs fail at the CLI boundary.
- Updated the jigsaw README library example to pass a full `JigsawBoardOptions` tagged union.

## Phase 3: React Jigsaw App Wrapper

- Removed app-local `LegacyJigsawBoardOptions`, exported piece-count helpers, and number overloads from `examples/react-crdt/src/apps/jigsaw/artifacts.ts`.
- Kept saved artifact compatibility by moving the old piece-count grid mapping behind private legacy artifact normalization only.
- Removed compact `{pieceCount, type, surface, tabs}` document-init handling from `JigsawApp.tsx`; document creation now validates full board options only.
- Workaround/behavior note: uploaded image processing no longer has a piece-count-specific high-resolution cap. The previous full-options path already used the default 720px max edge, so the new options-only path keeps that behavior.

## Phase 4: Jigsaw Strangers And Lobby Metadata

- Starting removal of compact private/public jigsaw game settings.
- Updated public lobby protocol, public lobby UI labels, and persisted lobby metadata validation to accept only `voronoi`/`monotile` board types.

## Phase 5: Test Migration

- Migrated `src/jigsaw/index.test.ts` from piece-count and compact type calls to explicit `JigsawBoardOptions` fixtures.
- Verification: `npm exec vitest -- run src/jigsaw/index.test.ts` passes.
- Migrated `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts` to explicit option fixtures and removed compact document-init/piece-count helper assertions.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts` passes.
- Migrated Strangers private game, persistence, mesh-session, public lobby client, playing, and app tests to full option fixtures and normalized lobby board metadata.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/meshSession.test.ts examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.test.ts examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` passes.
- Verification: `bun test examples/jigsaw-strangers-lobby/src/protocol.bun.test.ts examples/jigsaw-strangers-lobby/src/store.bun.test.ts` passes.

## Phase 6: Cleanup And Verification

- Cleanup searches found deleted type/helper names only in `.tasks/05t7d-remove-legacy` docs; no production or test references remain.
- Issue found: `examples/react-crdt/src/apps/jigsaw-strangers/catalogImageProcessing.ts` still used the old `processJigsawImageDataUrl(...)` overload. Updated it to the new options-only signature.
- Issue found: `privateGame.ts` still probed the old compact `image` field for titles. Removed that fallback and use `imageArtifact` only.
- Issue found during full Vitest: `examples/react-crdt/src/lib/peerjs/protocol.test.ts` still built a jigsaw snapshot from compact `{pieceCount, type}` params. Migrated it to full Voronoi options.
- Verification: `npm run typecheck` passes.
- Verification: `npm run typecheck:examples` passes.
- Verification: focused Vitest run across core jigsaw, React jigsaw, and Strangers tests passes (`8 passed`, `207 tests`).
- Verification: `npm exec vitest -- run` passes (`121 passed`, `1 skipped`; `1682 tests passed`, `3 skipped`).
