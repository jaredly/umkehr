# Plan: Jigsaw Downsampling and Zoom

## Decisions From Research

- Larger artifacts are acceptable up to about 5 MB if PeerJS transfer can chunk them.
- Higher-resolution sizing should apply to uploaded images and generated stock hue boards.
- Uploaded images should be resized only when the user presses `New document`, using the final selected piece count.
- Max zoom should be piece-count dependent: zoom far enough that one average piece width can occupy about 10% of the horizontal viewport.
- Canvas backing scale can stay as-is initially; evaluate visually/performance-wise after the image and zoom changes.
- A create-form warning for large images/piece counts is optional, depending on observed processing or transfer cost.

## Phase 1: Support Submit-Time Document Init Preparation

The current `AppDocumentInitializer` path validates synchronously and creates artifacts synchronously. Jigsaw needs an async submit-time step because image resizing requires image decode and canvas encoding.

Tasks:

- Extend the document initializer contract in `examples/react-crdt/src/lib/crdtApp.ts` with an optional async preparation hook, for example:
  - `prepare?(params: TInit): Promise<TInit> | TInit`
  - The hook should run after validation and before `initialState` / `initialArtifacts`.
- Add a helper such as `preparedDocumentInitParamsForApp(app, initParams)` that:
  - validates params using the existing initializer;
  - runs `prepare` if present;
  - validates the prepared params again;
  - returns prepared params for all document creation paths.
- Update all create-document paths that currently call `initialArtifactsForApp(app, initParams)` and/or `createInitialHistory(app, initParams)` to await prepared params first:
  - `examples/react-crdt/src/lib/solo/SoloApp.tsx`
  - `examples/react-crdt/src/lib/local/LocalSimulatorApp.tsx`
  - `examples/react-crdt/src/lib/peerjs/PeerJsApp.tsx`
  - `examples/react-crdt/src/lib/local-first/LocalFirstApp.tsx`
  - `examples/react-crdt/src/lib/server/ServerApp.tsx`
- Update `DocumentArchive` create UI to handle longer async creation cleanly:
  - disable the `New document` button while creation/preparation is running;
  - show the existing modal message area if preparation fails;
  - reset init params only after successful creation.

Acceptance criteria:

- Existing apps without `prepare` behave unchanged.
- Jigsaw can keep raw selected upload data in init params and produce a processed image only during document creation.

## Phase 2: Make PeerJS Artifact Transfer Handle Larger Payloads

The current PeerJS protocol rejects artifacts over `MAX_PEER_ARTIFACT_BYTES = 128_000`, which is incompatible with a 5 MB jigsaw image artifact.

Tasks:

- Replace the single-message artifact limit with a 5 MB effective artifact budget.
- Add chunked snapshot artifact transfer for PeerJS, or otherwise chunk the artifact payload before `DataConnection.send`.
  - Keep snapshot document metadata small.
  - Send artifact chunks with ids, indexes, total count, and a checksum/fingerprint tied to the artifact payload.
  - Reassemble on the receiving side before calling `onArtifacts`.
  - Reject incomplete, oversized, duplicate, or malformed chunk streams.
- Keep existing ephemeral message limits unchanged.
- Add protocol tests for:
  - a jigsaw snapshot with artifacts near the 5 MB target;
  - chunk reassembly success;
  - rejection above the 5 MB budget;
  - rejection of missing/out-of-order/invalid chunks.

Acceptance criteria:

- PeerJS can transfer a jigsaw document whose serialized image artifact is up to about 5 MB.
- Existing small snapshot/update behavior remains compatible.

## Phase 3: Move Jigsaw Upload Processing To Creation Time

`JigsawApp.tsx` currently downsamples immediately in the file input handler. Change it so selection records the original upload and final processing happens in the initializer `prepare` hook.

Tasks:

- Update `JigsawDocumentInitParams` to distinguish raw upload input from processed artifact output.
  - Raw form state can keep a `File` plus display metadata/status.
  - Prepared params should contain a valid `JigsawImageArtifact`.
- Change `renderFields` image handling:
  - On file select, store the raw `File` and original name/status.
  - Do not call `processJigsawImageFile` immediately.
  - If the user changes piece count after selecting an image, keep the raw upload so final sizing uses the final count.
- Add `documentInit.prepare` for jigsaw:
  - If no upload is present, return params unchanged.
  - If a raw upload is present, process it into a `JigsawImageArtifact` using final `pieceCount`, `surface`, and selected board type.
  - Preserve current error handling for unreadable/invalid images.
- Update validation to allow the raw upload state before preparation and require a valid processed image artifact after preparation.

Acceptance criteria:

- Selecting a file no longer permanently downsamples it before `New document`.
- Changing piece count before submitting affects the processed image size.
- Existing no-image jigsaw creation remains unchanged.

## Phase 4: Implement Piece-Count-Aware Image Sizing

Use a shared helper so uploaded images and stock hue boards follow the same resolution policy.

Tasks:

- Add a jigsaw sizing helper near the artifact/generation boundary, for example:
  - `targetJigsawImageSize(pieceCount, options, sourceSize?)`
  - `maxProcessedImageEdgeForPieceCount(pieceCount)`
  - `stockImageSizeForPieceCount(pieceCount, surface, orientation?)`
- Suggested starting policy:
  - `9/12/30/60`: retain 720px max edge / default 720x540 stock size.
  - `120`: target 1440px max edge.
  - `600`: target 2160px or 2880px max edge.
  - `1000`: target 2880px max edge, staying under the 5 MB artifact budget.
- Prefer a cell-size-based formula over a hard table if it stays simple:
  - use `gridForPieceCount(pieceCount)`;
  - target at least 72 to 96 source pixels per average rectangular cell;
  - clamp to a global max edge;
  - never upscale uploaded images beyond the original source dimensions.
- Preserve Mobius handling:
  - final processed dimensions must still allow the current horizontal/vertical Mobius split;
  - keep even-dimension adjustment on the split axis.
- Apply the helper to stock hue boards:
  - pass `imageSize` into `initialJigsawArtifacts` / `generateJigsawBoard` for 120+ stock puzzles.
  - make sure rectangular, Voronoi, hat, torus, and Mobius boards still produce valid piece geometry.

Acceptance criteria:

- 120+ custom-image boards use higher processed image dimensions when source images are large enough.
- 120+ stock hue boards use higher board image dimensions.
- Small piece counts keep current behavior.
- Serialized artifacts stay under the agreed 5 MB target unless the UI rejects/warns.

## Phase 5: Make Max Zoom Piece-Count And Viewport Dependent

Replace the fixed `maxZoom = 2.5` interaction cap with a computed cap based on average piece width and viewport width.

Tasks:

- Add a helper in `JigsawPanel.tsx`:
  - average piece width can come from `estimatedPieceSize(board).width` or board/grid dimensions.
  - target visual piece width = `viewportSize.width * 0.10`.
  - computed max zoom = `targetVisualPieceWidth / averagePieceWidth`.
  - clamp to a reasonable floor and ceiling so small boards do not get awkwardly low or extremely high zoom.
- Use computed max zoom in wheel zoom clamping.
- Ensure current viewport zoom is clamped down if board or viewport changes and the previous zoom is above the new cap.
- Keep `canvasBackingScale()` capped at 4 for the first implementation.
  - If visual QA shows blur at high zoom, revisit whether backing scale should use current zoom or a higher cap.

Acceptance criteria:

- Larger-piece-count boards can zoom substantially beyond the current 2.5 limit.
- The max zoom roughly allows one average piece width to cover 10% of the viewport width.
- Small boards remain comfortable and do not zoom to absurd levels.

## Phase 6: Tests And Verification

Unit/component tests:

- Add tests for the new image-sizing helper:
  - piece-count thresholds or formula outputs;
  - no upscaling beyond uploaded source size;
  - Mobius even-dimension behavior;
  - stock 120/600/1000 image sizes.
- Update jigsaw artifact tests that currently expect default `720x540` for all stock boards.
- Add tests for submit-time preparation:
  - raw image params become processed artifact params;
  - changing piece count before preparation changes target size;
  - invalid image processing returns a user-visible error.
- Add zoom helper tests:
  - computed max zoom for 120/600/1000 increases as average piece width shrinks;
  - clamps work at low/high viewport widths.
- Add/adjust PeerJS protocol tests for chunked artifacts and the 5 MB limit.

Manual/browser verification:

- Create 120, 600, and 1000 piece jigsaw documents with a high-resolution uploaded image.
- Confirm the processed board dimensions increase and visual detail remains usable at high zoom.
- Create 120, 600, and 1000 piece stock hue boards and confirm geometry, minimap, preview, dragging, and snapping still work.
- Check Mobius and torus boards with image uploads.
- Check PeerJS host/client load for a large jigsaw image artifact.
- Watch memory and interaction performance for 1000 pieces, especially tabbed/Voronoi boards.

## Optional Follow-Up

- Add a create-form warning when final image processing is expected to produce a large artifact or slow creation.
- If large artifacts are still too heavy, reduce high-count image caps or add a quality/size retry loop during WebP/JPEG encoding.
- If high zoom looks soft after the source-resolution fix, revisit dynamic canvas backing scale based on current zoom.
