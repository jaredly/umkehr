# Implementation Log: Jigsaw Downsampling and Zoom

## Phase 1: Submit-Time Document Init Preparation

- Started by inspecting `crdtApp.ts`, `DocumentManagerModal`, and the solo/local/peerjs/server/local-first create paths.
- Found that document creation callbacks are already async, but `AppDocumentInitializer`, `createInitialHistory`, `createInitialCrdtHistory`, and `initialArtifactsForApp` validate/create synchronously.
- Plan for this phase: add an optional async `prepare` hook and update create paths to run it once before building initial history/artifacts.
- Added `prepare?(params)` to `AppDocumentInitializer` and `prepareDocumentInitParamsForApp`.
- Updated solo, local simulator, PeerJS, local-first, and server blank-document creation to prepare init params before creating history/artifacts.
- Added a `creatingDocument` guard in `DocumentManagerModal` so slow preparation disables the submit button and avoids duplicate creation.

## Phase 2: PeerJS Artifact Transfer

- Starting from current protocol limit: `MAX_PEER_ARTIFACT_BYTES = 128_000`, with artifacts embedded directly in snapshot messages.
- Implementation direction: keep small artifacts inline; for larger artifact arrays, send JSON text chunks before the snapshot and reassemble them on the receiving side.
- Raised the effective PeerJS artifact budget to 5 MB and added `artifact-chunk` message validation.
- Updated `usePeerJsSync` to send large artifact arrays as JSON text chunks before the snapshot and reassemble/load them on the client.
- Workaround/limitation: chunks are validated by total byte count and artifact schema after reassembly. I did not add a cryptographic checksum; the existing artifact fingerprint validation still runs when artifacts load into the artifact store.
- Issue found during review: timestamp-based transfer ids could collide for duplicate sends in the same millisecond. Switched transfer ids to `crypto.randomUUID()` with a timestamp/random fallback.

## Phase 3/4: Jigsaw Upload Processing And Image Sizing

- Added shared piece-count-aware image sizing in `jigsaw/artifacts.ts`.
- Stock boards now pass larger `imageSize` for 120/600/1000 piece counts.
- Changed jigsaw file selection to keep the raw `File` in document-init params instead of immediately downsampling.
- Added `documentInit.prepare` for jigsaw so the image is decoded/resized only when `New document` is submitted, using the final selected piece count and surface.
- Preserved rejection for stale `imageStatus: "loading"` inputs even though the new form no longer uses a loading state.

## Phase 5: Piece-Count/Viewport Zoom

- Replaced the fixed interaction zoom cap with a computed cap from average piece width and viewport width.
- Kept the previous 2.5 cap as the minimum max-zoom so existing small boards do not lose zoom range.
- Kept canvas backing scale tied to the old 2.5 reference zoom and capped at 4, per the plan to evaluate visual quality before making backing scale dynamic.

## Phase 6: Tests And Verification

- Starting focused test/typecheck pass.
- Initial `npm run typecheck` failed because the package has no `typecheck` script; used `npm exec tsc -- -p tsconfig.json --noEmit` instead.
- TypeScript initially caught two bugs:
  - `JigsawPanel.tsx` computed `maxViewportZoom` before `viewportSize` was declared.
  - `usePeerJsSync.ts` used `satisfies` in a way that left `record` as a narrow union without the optional `error` field.
- Fixed both TypeScript issues.
- Added targeted tests for stock/upload image sizing and PeerJS artifact chunks.
- Verification passed:
  - `npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts src/lib/peerjs/protocol.test.ts`
  - `npm exec tsc -- -p tsconfig.json --noEmit`
  - `npm run build`
