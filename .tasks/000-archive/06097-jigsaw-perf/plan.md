# Plan: Jigsaw Strangers Mobile Performance

## Agreed Target

Use the reported reproduction as the primary acceptance case:

- Pixel 7a in normal battery mode.
- 60 Hz interaction target.
- Public Jigsaw Strangers game with two peers.
- Approximately 77 pieces.
- Catalog image.
- One open sub-board.
- Preview image off.
- Drag, pan, pinch, drop/snap, and initial/resume load all need improvement.

Users must remain free to choose larger puzzles. The implementation should optimize the 77-piece case first, then prove that the same architecture scales through the 200- and 500-piece options. Do not solve the problem by hiding or capping puzzle sizes.

## Phase 1: Establish The Exact Performance Harness

Build a reproducible production benchmark before changing the render architecture.

### Harness

- Add a dedicated Playwright performance configuration and package script, separate from correctness e2e tests so timing noise does not make the normal suite flaky.
- Run against `build:jigsaw-strangers` plus `preview:jigsaw-strangers`, not the Vite development build.
- Use a Pixel 7a-like viewport, DPR, touch input, and 4x CPU throttling for the automated comparison.
- Create a deterministic public game with two browser contexts, a catalog-image fixture at the same processed dimensions as a real catalog image, approximately 77 actual pieces, and one open sub-board.
- Keep network transfer timing separate from image decode/processing and atlas generation. Route a local catalog fixture for deterministic CPU measurements, and retain a manual real-network check.
- Run each sample multiple times and report median/p95 rather than relying on one run.

### Measurements

- Record navigation-to-home-ready, create/resume-to-board-visible, and board-visible-to-atlas-ready.
- Break the startup timeline down into JavaScript parse/evaluation, IndexedDB session/artifact load, artifact validation, catalog image decode, atlas generation, public lobby readiness, and PeerJS readiness. Do not include network wait in main-thread CPU budgets.
- Measure event-to-next-`requestAnimationFrame` latency for:
  - dragging one piece;
  - dragging a connected component;
  - one-finger main-board pan;
  - main-board pinch;
  - sub-board pan;
  - sub-board pinch;
  - sub-board panel movement/resize;
  - drop/snap completion.
- Record long tasks, DOM node counts, JS heap trend, and the number of rendered piece/minimap SVG nodes.
- Add lightweight `performance.mark`/`performance.measure` points around atlas generation and game persistence so startup and drop hitches can be attributed without a full trace.
- Produce machine-readable JSON plus a short console/Markdown summary. Do not commit volatile benchmark output as a correctness fixture.

### Initial Gates

- The exact 77-piece reproduction should reach p95 move-to-rAF latency at or below 16.7 ms for steady drag, pan, and pinch under the agreed harness.
- Steady interaction should produce no task longer than 50 ms.
- Drop/snap should not produce a task longer than 100 ms; tighten this after the baseline identifies persistence cost.
- Keep the research scaling gates for follow-up validation:
  - 200 pieces: p95 below 25 ms.
  - 500 pieces: p95 below 33 ms while the renderer work continues toward 60 Hz.

## Phase 2: Finish Cursor Throttling And Bound Ephemeral State

The adjacent `06096-jigsaw-cursors` implementation is already in progress in the working tree. Complete and verify it instead of recreating the cursor callback changes in this task.

### Complete `06096`

- Preserve the new `onPieceMoved` flow: publish only after a completed move or jump, never from raw pointer movement.
- Finish protocol, social-state, component, and peer e2e coverage for main-board and sub-board markers.
- Verify closed sub-boards render the remote marker over the pill and open sub-boards render it at the sub-board position.
- Remove the old 50 ms live-cursor throttle/ref if completed moves are now the only cursor source; a fast second completed move must replace the first marker rather than be dropped.

### Bound Cursor And Transport State

- Give cursor/last-move messages a stable replaceable ID per actor, for example `jigsaw-cursor:${actor}`. Continue using unique IDs for chat messages.
- Avoid applying a local cursor message to React social state when local cursors are always filtered from rendering. Still publish it to peers and keep presence/profile behavior unchanged.
- Replace the permanent social `seenIds` object with bounded dedupe appropriate to each event kind, or rely on the bounded ephemeral-store contract once that contract is explicit.
- Make the core ephemeral store physically prune expired records during add/notify and/or on a scheduled sweep. Ensure stale/expired subscriber transitions still fire.
- Replace `seenEphemeralBatchesRef`'s unbounded `Set` with a bounded recent-batch cache or TTL/LRU structure. Preserve mesh forwarding dedupe.

### Tests

- Add core ephemeral-store tests that publish sustained unique and replacement messages, advance time, sweep/prune, and assert bounded record/index cardinality.
- Add mesh tests proving a replay inside the dedupe window is rejected and old batch IDs are evicted safely.
- Add a social-state soak test representing at least ten minutes of cursor/presence traffic and assert state size remains proportional to peers plus the bounded chat history.

## Phase 3: Remove Full Minimap Work From Interaction Frames

The minimap path serializer was the largest named application function in the CPU attribution sample. Address it as the first low-risk render optimization.

### Static Minimap Layer

- Precompute each piece's minimap SVG `d` string once per board artifact instead of calling `svgPathForMask` on every minimap render.
- Split minimap rendering into:
  - a stable piece layer;
  - transient positions for the actively dragged component;
  - the viewport rectangle/torus cut indicators.
- Memoize individual minimap pieces with primitive position/placed props so unaffected paths do not reconcile during drag or pan.
- Keep the minimap's visible output, hit target, placed/unplaced styling, torus/mobius indicators, and recenter interaction unchanged.
- If memoized SVG still misses the 77-piece budget, draw the stable minimap piece layer to one canvas and retain SVG/DOM only for dynamic indicators and input.

### Tests And Gate

- Add focused rendering tests showing static minimap paths do not change when only viewport pan changes and only active pieces change during a drag.
- Rerun the exact benchmark and retain the change only if steady drag/pan CPU and allocations decrease without increasing atlas/GPU memory materially.

## Phase 4: Separate Stable Projection From Transient Drag State

Stop rebuilding the complete puzzle layout and projection for every pointer move.

### Projection API

- Refactor `projectJigsawBoard` so callers can reuse a precomputed `PuzzleLayout`, or split it into explicit stable-base and transient-overlay functions.
- Compute the base layout/projection only when one of these changes:
  - CRDT positions/connections/sub-boards;
  - position metadata/version maps;
  - board artifact;
  - local staged-piece layout.
- During drag, compute positions only for the active connected component and any torus/mobius paired copies required by that component.
- Do not rebuild render/snap/minimap maps for unaffected pieces on each move.
- Reuse the same stable layout at drop time, then reconcile once against `editor.latest()` before generating snap candidates and patches so remote concurrent moves remain correct.

### Render Layers

- Split the board into memoized stable piece layers and a transient active-piece layer.
- Keep inactive `JigsawPieceView` props referentially stable during drag.
- Render the active layer in the correct plane, torus/mobius surface, outer area, or sub-board without duplicating the component in its base layer.
- Preserve:
  - connected-component z-order;
  - remote-move animation;
  - snap pulse and jump animation;
  - component outer borders;
  - torus/mobius wrapped copies;
  - sub-board placement;
  - clue/reshuffle behavior;
  - local/remote CRDT convergence.

### Pointer Scheduling

- Store the latest raw pointer position in a ref and schedule at most one transient drag update per animation frame.
- Flush the latest pending pointer before `pointerup`/drop so snap calculations use the final input position.
- Clean up a scheduled frame on cancel/unmount and preserve pointer-capture behavior.

### Tests And Gate

- Extend projection unit tests for plane, torus, mobius, connected components, and sub-boards using a supplied base layout.
- Add component tests that count renders or compare stable element props during repeated pointer moves.
- Keep existing drag/drop, snapping, double-tap jump, remote animation, and peer synchronization tests passing.
- Rerun the exact benchmark. After Phases 3 and 4, 77-piece steady drag should meet the 16.7 ms p95 gate before moving on to renderer replacement work.

## Phase 5: Isolate Main-Board And Sub-Board Gestures

The reported issue includes pan and pinch, and the reproduction has one sub-board. Optimize both gesture paths rather than treating sub-boards as a later edge case.

### Main Board

- Move the live canvas transform into a small memoized viewport layer or a ref-driven CSS transform so pan does not rerender every piece.
- Coalesce pan and pinch input to one update per animation frame.
- Keep authoritative viewport values in refs during a gesture and commit React state at the rate needed by minimap/overlay UI and once at gesture end.
- Remove `renderScale` as a per-frame invalidation source for every piece if the existing `vector-effect="non-scaling-stroke"` can provide the intended border width. Otherwise propagate scale through one container-level CSS variable rather than changing every piece prop.
- Keep cursor/remote marker coordinate transforms reading the latest viewport refs so marker placement remains correct during live gestures.

### Sub-Boards

- Apply the same rAF coalescing and stable piece-layer approach to sub-board pan and pinch.
- Keep transient sub-board viewport/frame/resize values local to `JigsawSubBoardDock` during a gesture.
- Commit the final clamped viewport/frame/dimensions to `JigsawSubBoardLocalState` at gesture end, with controlled interim updates only when another overlay depends on them.
- Debounce `saveJigsawSubBoardLocalState`; do not call `localStorage.setItem` for every sub-board pointer event.
- Cache gesture-start element rectangles and coordinate transforms instead of repeating avoidable layout reads inside the move loop.

### Compositor Validation

- Test `will-change: transform`/layer promotion only on the moving canvas wrapper, not each piece.
- Compare layer count and GPU/renderer memory before keeping compositor hints. Remove hints that trade a small CPU gain for excessive memory on the Pixel 7a.

### Tests And Gate

- Preserve existing main-board and sub-board touch tests, including pointer add/remove transitions during pinch.
- Add assertions that one gesture produces bounded React/local-storage updates and commits the correct final viewport.
- Require the exact reproduction's main and sub-board pan/pinch paths to meet the 16.7 ms p95 gate.

## Phase 6: Reduce Catalog Atlas And Drop-Time Persistence Cost

The answered reproduction uses a catalog image and reports load and drop/snap lag, so the stock-image drag profile is not sufficient. Address these paths after interaction rendering is isolated, using the Phase 1 marks to verify ownership.

### Atlas/Image Setup

- Measure source decode, source-canvas creation, atlas draw, `toBlob`, object URL creation, and first SVG image paint separately.
- Avoid upscaling a catalog source into a much larger interpolated atlas when no additional source detail exists.
- For plane puzzles, evaluate using the processed source image/canvas directly rather than creating a second enlarged atlas solely for clipping.
- For torus/mobius boards, retain required wrap margins but cap backing pixels using useful source resolution, displayed zoom, DPR, edge limit, and a mobile memory budget.
- Release temporary canvas/image references as soon as encoding/decoding completes.
- Evaluate `createImageBitmap`/`OffscreenCanvas` only where it moves measurable decode/draw work off the main thread and has a reliable fallback.
- Preserve visual quality at normal zoom and the existing maximum supported zoom; compare screenshots on DPR 1, 2, and the Pixel-like DPR.
- Inspect production coverage and parse/evaluation time. If the main bundle remains a material startup owner after image/persistence work, dynamically split home/create UI, board/geometry code, and optional advanced creator code along route boundaries without delaying an immediate saved-game resume.

### Persistence

- Split game-history writes from immutable artifact writes.
- Persist catalog image and board artifacts at game creation or when their fingerprint changes, not after every local or remote move.
- On a normal move, clone/write only the changed history/game record and its existing artifact manifest.
- Serialize concurrent save requests through a latest-state queue so an older async IndexedDB completion cannot overwrite newer history.
- Consider a short coalescing window for bursts of remote updates, but preserve crash/reload durability and flush on visibility change/page hide where supported.
- Keep save failure reporting tied to the latest requested revision.

### Tests And Gates

- Add persistence-driver tests asserting repeated history saves do not rewrite unchanged artifacts and that artifact changes still update atomically with the manifest.
- Test concurrent/rapid saves, failed writes, reload recovery, public resume, and private resume.
- Add an e2e case that moves pieces in a catalog-image game, reloads, and verifies the latest move and artifacts.
- Require atlas setup to avoid a main-thread task over 50 ms in the deterministic 77-piece catalog fixture under the harness, or document the remaining browser decode task if it cannot be controlled.
- Require drop/snap to avoid a task over 100 ms and show a material reduction in IndexedDB bytes/work per move.

## Phase 7: Scale Through 200 And 500 Pieces

After the Pixel 7a 77-piece case meets the 60 Hz target, rerun the same interaction suite at 200 and 500 pieces.

- Record how DOM nodes, JS heap, renderer/GPU memory, and latency scale after the stable-layer changes.
- Cull offscreen piece DOM with a generous interaction margin if many staged pieces are outside the viewport and culling can preserve hit testing, animations, minimap state, and keyboard access.
- If 500 pieces still misses the 33 ms interim gate, prototype a canvas-based stable piece layer while keeping a small DOM interaction/accessibility layer for active/focused pieces.
- Use an existing spatial index or the project's established piece geometry for hit testing; do not add per-frame linear hit testing over all pieces.
- Treat a canvas renderer as a measured escalation. Keep the SVG implementation until the prototype proves lower frame time and acceptable memory/visual quality on the Pixel 7a.
- Do not remove or hide the user's chosen piece count. If rendering quality must adapt, prefer dynamic atlas quality or renderer strategy over changing puzzle semantics.

## Phase 8: Final Verification And Rollout

### Automated

- Run targeted unit/component suites for jigsaw projection, board gestures, minimap, social protocol/state, ephemeral storage, mesh dedupe, and persistence.
- Run the existing jigsaw solo and Jigsaw Strangers peer e2e suites.
- Run `build:jigsaw-strangers` and the dedicated production performance suite.
- Compare the exact reproduction plus 30, 80, 200, and 500-piece results against the recorded baseline.

### Physical Pixel 7a

- Capture Chrome Remote Debugging performance traces for:
  - first public game load with a catalog image;
  - resume from IndexedDB;
  - main-board drag/pan/pinch;
  - sub-board drag/pan/pinch;
  - snap/drop;
  - a second connected peer receiving and sending moves.
- Test at normal temperature and after several minutes of interaction to expose thermal or time-dependent degradation.
- Confirm steady 77-piece interactions render smoothly at 60 Hz and no longer spend frames rebuilding unaffected minimap paths, projections, or piece elements.
- Confirm memory stabilizes after atlas creation and repeated gestures rather than climbing for the life of the session.

### Rollout

- Land phases in reviewable commits with benchmark results recorded in the PR description.
- Keep each optimization independently revertible.
- Do not combine the optional canvas renderer with the lower-risk minimap/projection/persistence fixes in one change.
