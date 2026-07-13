# Plan: Remove Jigsaw Legacy Board Options

## Decisions

- Remove both core `JigsawLegacyBoardOptions` and app-local `LegacyJigsawBoardOptions`.
- Remove the legacy piece-count preset API: `JigsawPieceCount`, `gridForPieceCount(...)`, and `isJigsawPieceCount(...)` should no longer be exported as generation utilities.
- Remove the no-argument `generateJigsawBoard()` path. Callers should use `defaultVoronoiJigsawBoardOptions()` or another explicit `JigsawBoardOptions` value.
- Delete the dedicated rectangular generation path.
- Delete `rectangular`, `hat`, and `hex` as creation/preset board-type labels. User-facing creation should use the current normalized board families: `voronoi` and `monotile`.
- The CLI should validate JSON input at runtime before calling the generator.
- Do not add a special public API guard test solely for the deleted legacy type names.

## Non-Goals

- Do not remove saved board artifact compatibility. Keep normalization for older serialized boards that lack fields such as `bounds`, `surfaceSize`, or `mobiusOrientation`.
- Do not remove generated board artifact `pieceCount`. It remains board metadata and is still useful for display, packing, lobby listings, and gameplay.
- Do not migrate old persisted local/private/public saved-game data unless a touched persistence path already requires explicit normalization. Prefer dropping legacy creation inputs while keeping artifact loading intact.

## Phase 1: Core Jigsaw API Cleanup

Update `src/jigsaw` so the reusable package only accepts explicit `JigsawBoardOptions`.

Concrete work:

- In `src/jigsaw/types.ts`, remove:
  - `JigsawLegacyBoardOptions`
  - `JigsawLegacyGenerationType`
  - `JigsawPieceCount`
- In `src/jigsaw/generate.ts`, replace the overload set with:

  ```ts
  export function generateJigsawBoard(options: JigsawBoardOptions): JigsawBoard;
  ```

- Remove the old resolver layer:
  - `DEFAULT_JIGSAW_PIECE_COUNT`
  - `ResolvedRectangularJigsawBoardOptions`
  - `ResolvedJigsawBoardOptions`
  - `resolveJigsawBoardOptions(...)`
  - `resolveLegacyJigsawBoardOptions(...)`
  - `legacyShapesAcross(...)`
  - `squareishGrid(...)` if it is no longer referenced
- Remove core exports and implementations for:
  - `gridForPieceCount(...)`
  - `isJigsawPieceCount(...)`
- Delete `generateRectangularJigsawBoard(...)` and rectangular-only helpers that become unreachable.
- Keep shared geometry helpers that are still used by Voronoi/monotile generation, even if their names mention rectangular geometry only because they manipulate rectangle bounds or masks.
- Update `src/jigsaw/index.ts` to stop exporting deleted types and helpers.

Expected result:

- Core generation only accepts `monotile` or `voronoi` tagged options.
- There is no public or internal core path from loose options, preset piece counts, `grid`, `rectangular`, `hat`, or `hex`.

## Phase 2: CLI Validation And Docs

Make the package CLI match the stricter core API.

Concrete work:

- Add runtime validation in `src/jigsaw/jigsaw-board-svg.ts` for the required `JigsawBoardOptions` union.
- Validate common fields:
  - `type`
  - `imageSize`
  - `shapesAcross`
  - `tabs`
  - `seed`
  - `margin`
- Validate monotile-specific fields:
  - `monotileOrigin`
  - `clipToBoard`
- Validate Voronoi-specific fields:
  - `fundamentalShape`
  - `jitterRatio`
  - `dropAreaRatio`
  - `suppressTabsBelowEdgeLengthRatio`
  - surface and Mobius orientation combinations
- Keep optional script-only fields validated separately:
  - `stroke`
  - `strokeWidth`
  - `showBounds`
- Make invalid CLI input fail with a clear message before generation.
- Update `src/jigsaw/README.md` examples to use full tagged-union JSON/options.

Expected result:

- The CLI no longer accepts the old README form such as `{"pieceCount":12}` or `generateJigsawBoard(30, ...)`.
- Invalid JSON objects fail at the CLI boundary instead of relying on TypeScript-only checking.

## Phase 3: React Jigsaw App Wrapper

Remove app-local legacy creation and make document initialization use full `JigsawBoardOptions`.

Concrete work:

- In `examples/react-crdt/src/apps/jigsaw/artifacts.ts`, remove:
  - `JigsawPieceCount`
  - `JigsawGenerationType = CoreJigsawGenerationType | 'rectangular' | 'hat' | 'hex'`
  - `LegacyJigsawBoardOptions`
  - exported `DEFAULT_JIGSAW_PIECE_COUNT`
  - exported `isJigsawPieceCount(...)`
  - exported `gridForPieceCount(...)`
  - number/preset overloads for `generateJigsawBoard(...)`
  - number/preset overloads for `initialJigsawArtifacts(...)`
  - `optionsFromLegacyPieceCount(...)`
  - `maxJigsawImageEdgeForPieceCount(...)` and `stockJigsawImageSize(...)` if no remaining full-options path needs them
- Keep private artifact-only helpers for saved artifact normalization:
  - `legacyRectangularBounds(...)`
  - `legacySurfaceSize(...)`
  - a private old-piece-count-to-grid helper if needed only for legacy artifact bounds
- Change app `generateJigsawBoard(...)` to require `JigsawBoardOptions`.
- Change `initialJigsawArtifacts(...)` to require explicit board options, with `defaultVoronoiJigsawBoardOptions()` used by callers that want a default.
- In `examples/react-crdt/src/apps/jigsaw/model.ts`, stop re-exporting deleted piece-count and legacy generation helpers.
- In `examples/react-crdt/src/apps/jigsaw/jigsawImageProcessing.ts`, remove number/piece-count overloads:
  - accept `JigsawBoardOptions` only;
  - replace old piece-count max-edge sizing with an options-based or fixed processing policy that preserves current full-options behavior.
- In `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`, remove compact init support:
  - `CompactJigsawDocumentInitParams`
  - `normalizeCompactJigsawBoardOptions(...)`
  - `compactJigsawType(...)`
  - `isCompactJigsawDocumentInitParams(...)`
  - branching in `validate(...)`, `prepare(...)`, and `initialArtifacts(...)`
- Keep `defaultCreateParams()` based on `defaultVoronoiJigsawBoardOptions()`.
- Keep `JigsawBoardCreator` as the primary creation UI, since it already uses full options and exposes `voronoi`/`monotile`.

Expected result:

- The React jigsaw app accepts only complete board options for new document creation.
- Existing saved artifacts still load.
- The app no longer exposes piece-count presets or `rectangular`/`hat`/`hex` creation values.

## Phase 4: Jigsaw Strangers And Lobby Metadata

Remove compact board settings from private/public game creation and update lobby board-type metadata to the normalized families.

Concrete work:

- In `examples/react-crdt/src/apps/jigsaw-strangers/types.ts`, remove `CompactJigsawBoardSettings`.
- Make `JigsawGameSettings` based on full `JigsawBoardOptions` plus optional image artifact only.
- In `examples/react-crdt/src/apps/jigsaw-strangers/privateGame.ts`:
  - change `defaultPrivateJigsawGameSettings` to `defaultVoronoiJigsawBoardOptions()`;
  - remove `'pieceCount' in settings` branches;
  - derive display piece count from `generateJigsawBoard(boardOptions).pieceCount`;
  - make `lobbyBoardType(...)` return only `monotile` or `voronoi`;
  - simplify title/shape logic around normalized options.
- In `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`:
  - remove the separate piece-count, rectangular, hat, and hex preset controls;
  - reuse full `JigsawBoardCreator` settings as the source of truth;
  - keep generated piece count as display metadata, not as a creation input;
  - update image processing to pass full options only.
- In public lobby types/client/server:
  - update `JigsawBoardType` from `'rectangular' | 'voronoi' | 'hat' | 'hex'` to the normalized public values;
  - update validation in `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.ts`;
  - update `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyTypes.ts`;
  - update `examples/jigsaw-strangers-lobby/src/store.ts` and server tests;
  - keep `pieceCount` in lobby entries as generated metadata.
- Update private game persistence validation:
  - stop accepting compact legacy settings for newly persisted games;
  - preserve any separate compatibility loader only if tests require old local saved-game records to open.

Expected result:

- Jigsaw Strangers creates games from the same normalized settings model as the core jigsaw app.
- Public lobby metadata no longer uses deleted board-type labels.
- Lobby `pieceCount` remains an informational generated count.

## Phase 5: Test Migration

Update tests to construct explicit board options and remove assertions around deleted APIs.

Core tests:

- Rewrite `src/jigsaw/index.test.ts` to call `generateJigsawBoard(defaultVoronoiJigsawBoardOptions-like fixtures)` or local test fixture builders.
- Replace rectangular generation tests with explicit zero-jitter square Voronoi behavior where that coverage is still valuable.
- Replace old `hat` tests with `monotile` tests.
- Replace old `hex` tests with `voronoi` plus `fundamentalShape: 'hex'`.
- Remove `isJigsawPieceCount(...)` and `gridForPieceCount(...)` tests.
- Keep SVG serialization tests using full options.

React jigsaw tests:

- Update `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts` imports and fixture helpers.
- Replace `generateJigsawBoard(12)` and `initialJigsawArtifacts(60, ...)` calls with explicit default/full option helpers.
- Keep tests for legacy serialized artifact normalization.
- Remove document-init tests for compact `{pieceCount, type, surface, tabs}` params.
- Add/update tests showing full option document-init validation and initial artifact generation.

Jigsaw Strangers tests:

- Update private game, public lobby, persistence, and UI tests to use normalized options.
- Remove tests for rectangular/hat/hex create controls.
- Keep tests for generated piece-count display and lobby metadata.

E2E tests:

- Update helpers that currently create documents with `{pieceCount, boardType, surface}`.
- Use the current board creator controls or direct full init params, depending on how the test helper works.

## Phase 6: Cleanup And Verification

After implementation, search for deleted symbols and old creation labels.

Required cleanup searches:

```sh
rg -n "JigsawLegacyBoardOptions|JigsawLegacyGenerationType|LegacyJigsawBoardOptions"
rg -n "JigsawPieceCount|gridForPieceCount|isJigsawPieceCount|DEFAULT_JIGSAW_PIECE_COUNT"
rg -n "type: 'rectangular'|type: \"rectangular\"|type: 'hat'|type: \"hat\"|type: 'hex'|type: \"hex\""
rg -n "generateJigsawBoard\\([^,{)]*\\)|initialJigsawArtifacts\\([^,{)]*\\)"
```

Expected remaining matches:

- Research/plan docs.
- Legacy serialized artifact test names or helper names, if they refer to old saved data rather than new creation APIs.
- Human-readable titles such as "Hex" only where they refer to Voronoi `fundamentalShape: 'hex'`, not board type `hex`.

Suggested verification:

```sh
npm run typecheck
npm exec vitest -- run src/jigsaw/index.test.ts examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers
npm run build
npm exec vitest -- run src/package-smoke.test.ts
```

If the jigsaw-strangers lobby package changes:

```sh
cd examples/jigsaw-strangers-lobby
bun run typecheck
bun run test
```

If UI flows change:

```sh
npm run test:e2e -- --grep jigsaw
```

## Acceptance Criteria

- `JigsawLegacyBoardOptions`, `JigsawLegacyGenerationType`, and app-local `LegacyJigsawBoardOptions` are gone.
- Core `generateJigsawBoard` requires explicit `JigsawBoardOptions`.
- No new-document creation path accepts piece-count presets or `rectangular`/`hat`/`hex` board type aliases.
- CLI rejects incomplete or malformed options with clear validation errors.
- Existing serialized board artifacts still normalize and load.
- Jigsaw app and Jigsaw Strangers tests pass with normalized `voronoi`/`monotile` settings.
