# Research: Jigsaw Strangers Mobile Performance

## Scope

This analysis covers `examples/react-crdt`, primarily the Jigsaw Strangers playing surface and the shared `JigsawBoard` it renders.

The reported symptom is broad ("a little laggy" on a Pixel), so I examined:

- piece dragging;
- board pan and pinch architecture;
- React render and SVG/DOM cost as puzzle size grows;
- multiplayer cursor/presence traffic;
- CRDT save/sync work;
- image-atlas memory pressure.

No physical Pixel trace was available. The measurements below are controlled Chromium measurements intended to identify scaling behavior, not to stand in for a trace from the affected phone.

## Summary

There are two high-confidence performance problems.

1. **Transient pointer movement rebuilds too much of the puzzle.** Every drag move updates React state, recomputes drag positions, calls `projectJigsawBoard`, rebuilds the puzzle layout, creates new projection maps for all pieces, rebuilds the minimap's SVG children, and reconciles all piece views. Production measurements show a clear size breakpoint: the 494-piece puzzle has 54.7 ms p95 event-to-next-animation-frame latency under 4x CPU throttling.

2. **Live multiplayer cursors create unbounded and increasingly expensive ephemeral state.** The current cursor path sends a new uniquely identified message up to 20 times per second. Remote ephemeral records use those unique IDs, the core store does not sweep itself, the social `seenIds` object is never bounded, and the mesh's ephemeral dedupe set is never bounded. The adjacent task `06096-jigsaw-cursors` plans to publish only after a completed move; that will greatly reduce the rate, but stable cursor IDs and bounded caches are still needed.

Large puzzles also carry a substantial rendering and memory baseline: the 494-piece production case created 4,494 DOM elements, including 497 SVGs, 1,978 paths, 494 clip paths, and 494 SVG image nodes. Its pre-drag JS heap reading was about 80 MB, before accounting for canvas backing stores and browser/GPU image memory.

## Measurement Method

I profiled the production Jigsaw Strangers build with:

- Chromium 149;
- a `412 x 915` viewport and `2.625` device pixel ratio;
- touch pointer events;
- 4x CDP CPU throttling;
- a local PeerJS server;
- private, stock-image, irregular plane puzzles;
- no remote player;
- 90 pointer moves during a piece drag.

The latency column is elapsed time from dispatching a pointer move until the next `requestAnimationFrame` callback. It includes the application work that blocks the next frame. Heap values are directional snapshots without forced GC and should not be treated as exact retained-memory measurements.

| Size | Actual pieces | DOM elements | JS heap before drag | p95 move-to-rAF | Samples >25 ms | Samples >40 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Small | 30 | 318 | 8.0 MB | 9.7 ms | 0/90 | 0/90 |
| Medium | 80 | 768 | 11.7 MB | 13.8 ms | 0/90 | 0/90 |
| Large | 192 | 1,776 | 25.3 MB | 28.8 ms | 11/90 | 0/90 |
| Huge | 494 | 4,494 | 79.8 MB | 54.7 ms | 90/90 | 89/90 |

An unminified CPU attribution sample on the 494-piece case was intentionally used only to recover function names. React JSX element creation dominated sampled CPU. The largest named application function was `JigsawMinimap.svgPathForMask`, followed by `areJigsawPieceViewPropsEqual`. This agrees with the source-level render path and the production scaling results.

The production bundle builds successfully. Its main JavaScript asset is 868.23 kB minified / 223.18 kB gzip. That contributes to startup parse/evaluation cost, but it does not explain the continuous drag slowdown.

## Finding 1: Whole-Puzzle Work During Drag

`JigsawBoard.updateDrag` calls `setDrag` on every raw pointer move (`JigsawBoard.tsx:1033-1061`). The new drag object invalidates the following chain:

- `dragPositions` calls `projectJigsawDrag` (`JigsawBoard.tsx:704-720`).
- `activeComponent` is rebuilt (`JigsawBoard.tsx:721-734`).
- `projection` calls `projectJigsawBoard` (`JigsawBoard.tsx:735-746`).
- `projectJigsawBoard` calls `buildPuzzleLayout` again and creates new render/snap/minimap maps for the complete puzzle (`jigsaw.ts:452-578`).
- This duplicates the separate `buildPuzzleLayout` already memoized by `JigsawBoard` (`JigsawBoard.tsx:507-510`).
- The render loops visit every board piece (`JigsawBoard.tsx:2045-2129`). `JigsawPieceView` is memoized, but React still creates elements and calls its custom comparator (`JigsawBoard.tsx:3955-4066`).
- `JigsawMinimap` maps every projected piece into a new SVG `<path>` and serializes every mask into an SVG path string on each render (`JigsawMinimap.tsx:166-179`, `JigsawMinimap.tsx:252-269`).

The minimap is especially wasteful during a drag: only the dragged component and viewport indicator can change, but all piece path strings and React elements are regenerated.

### Recommended Direction

1. Split the stable board projection from the transient drag overlay.
   - Compute a base layout/projection only when CRDT state, artifacts, metadata, or local staging positions change.
   - Compute only the active component's transient positions during a drag.
   - Render the stable piece layer separately from the active drag layer so a pointer move does not rebuild/reconcile every piece.
   - Let `projectJigsawBoard` accept a precomputed layout, or introduce a projection helper that does not call `buildPuzzleLayout` again.

2. Fix the minimap before considering a renderer rewrite.
   - Precompute each piece's minimap `d` string once per board artifact.
   - Memoize individual minimap pieces or draw the static pieces to one canvas.
   - Update only the dragged component and viewport rectangle during movement.

3. Coalesce pointer work to one update per animation frame.
   - Store the latest pointer event in a ref and process it from a single scheduled `requestAnimationFrame`.
   - Do the same for one-finger pan and pinch updates.
   - This limits work on devices that deliver pointer events faster than the display refresh rate, but it is complementary to reducing per-frame work; throttling alone will not make the 494-piece path cheap.

4. Isolate viewport transforms.
   - Pan and pinch currently set React viewport state on every gesture update (`JigsawBoard.tsx:1229-1275`).
   - Pinch also changes `renderScale`, which is a prop of every piece and therefore invalidates every `JigsawPieceView` comparator (`JigsawBoard.tsx:1836`, `JigsawBoard.tsx:1897`, `JigsawBoard.tsx:4058`).
   - Keep the live canvas transform in a small viewport layer or ref-driven CSS transform, while committing semantic state at controlled intervals/end of gesture.
   - Re-evaluate whether per-piece `strokeWidth` must change with zoom given the existing `vectorEffect="non-scaling-stroke"`.

## Finding 2: Cursor/Ephemeral State Grows With Time

The current cursor path has several compounding costs:

- Every board pointer move calls `emitBoardPointerMove`, even when no piece is being dragged (`JigsawBoard.tsx:1033-1035`, `JigsawBoard.tsx:2200-2216`).
- `sendCursor` throttles to 50 ms, or 20 messages/second, and gives every cursor event a unique ID (`JigsawStrangersSocial.tsx:206-220`).
- `publish` immediately applies each local cursor to React social state, so ordinary local pointer motion rerenders `JigsawStrangersGame` (`JigsawStrangersSocial.tsx:82-93`). The board is not memoized, and its inline overlay callback is recreated by the parent (`JigsawStrangersPlaying.tsx:719-739`).
- Remote unique IDs accumulate in `createEphemeralStore.byId`. Records older than 30 seconds are filtered from reads, but records are only physically removed by `sweep`; no runtime caller invokes `sweep` (`packages/core/src/ephemeral.ts:62-89`, `packages/core/src/ephemeral.ts:179-186`). Each add therefore iterates an ever-growing ID set when notifying subscribers.
- The social reducer clones `seenIds` for every new message and never removes entries (`socialState.ts:50-92`).
- `seenEphemeralBatchesRef` adds every forwarded ephemeral batch ID and is also never pruned (`usePeerJsMeshSync.ts:146-149`, `usePeerJsMeshSync.ts:757-764`).
- `useJigsawStrangersSocialLayer` receives the whole current ephemeral record array and reparses/replays it whenever the array changes (`JigsawStrangersSocial.tsx:155-168`). At 20 cursor messages/second, one remote actor can have up to 600 non-expired cursor records after 30 seconds.

The planned `06096-jigsaw-cursors` change (publish only after a completed piece move) should be implemented first because it removes the high-rate pointer stream and matches the desired product behavior. It does not by itself repair the unbounded store/dedupe structures.

### Recommended Direction

- Use a stable replaceable ephemeral ID for cursor/last-move state, such as `jigsaw-cursor:${actor}`. Keep unique IDs for chat events.
- Do not apply the local cursor marker to social React state when the UI never renders the local actor's cursor.
- Add bounded TTL/LRU behavior to mesh ephemeral dedupe.
- Make the core ephemeral store prune expired entries during add/notify and/or schedule `sweep`. Add a cardinality regression test with sustained replacement and unique messages.
- Replace the social layer's permanent `seenIds` object with bounded per-event-kind dedupe, or rely on the bounded transport/store contract.
- Keep remote cursor overlay updates outside the expensive board subtree, or memoize the stable board with stable callbacks and overlay props.

## Finding 3: DOM, SVG, And Atlas Memory

Each normal piece is a button containing an SVG, per-piece clip path, one shared-atlas `<image>` reference, border path, and hit path (`JigsawBoard.tsx:3955-4035`, `JigsawBoard.tsx:4143-4225`). The minimap adds another SVG path per piece. This produces the measured 4,494-element DOM for a 494-piece plane puzzle before sub-boards or remote cursors are considered.

The shared atlas is an improvement over one canvas per piece, but its backing scale is aggressive on high-DPR phones:

- `canvasBackingScale()` uses `ceil(devicePixelRatio * 2.5)`, capped at 4 (`JigsawBoard.tsx:4493-4498`). A Pixel-class DPR therefore normally selects 4x.
- Atlas allocation is capped at 8,192 pixels per edge and 32 million pixels (`JigsawBoard.tsx:270-272`, `JigsawBoard.tsx:4424-4428`). A 32-million-pixel RGBA canvas is approximately 128 MB uncompressed, separate from JS heap and possible decoded/GPU copies.
- The atlas is encoded to PNG with `canvas.toBlob`, temporarily retaining source canvas, atlas canvas, encoded blob, and decoded render resource during setup (`JigsawBoard.tsx:4296-4320`, `JigsawBoard.tsx:4431-4486`).

This likely contributes to startup pauses, memory pressure, garbage collection, and thermal sensitivity on large catalog-image puzzles. It is not the first explanation for continuous drag cost, because the atlas is not regenerated during a drag.

### Recommended Direction

- Record renderer/GPU memory and atlas generation time on the affected phone before changing image quality.
- Base atlas scale on the maximum useful on-screen piece scale, not `DPR * 2.5` alone; use a lower pixel/edge cap on memory-constrained mobile devices.
- Release temporary canvas references as soon as encoding completes and evaluate `ImageBitmap`/`OffscreenCanvas` where supported.
- If the base-projection and minimap fixes are insufficient for 200/500 pieces, prototype one canvas-based piece layer with a lightweight hit-test index. A full renderer rewrite is higher risk and should not be the first change.
- Consider warning, defaulting away from, or temporarily capping the 500-piece option on phones until it meets an explicit interaction budget.

## Lower-Priority Observations

- Snap candidate work is neighbor-based and runs on drop, not continuously, so it is unlikely to cause the sustained drag lag (`jigsaw.ts:1676-1775`).
- Every local or remote CRDT move clones serializable history/artifacts and writes the session to IndexedDB (`JigsawStrangersPlaying.tsx:387-396`, `privateGamePersistence.ts:101-128`). This can cause a drop-end hitch, especially with large custom image artifacts, but the artifact is stored separately and this path did not dominate the continuous-drag sample.
- The production bundle's 223 kB gzip JavaScript payload is worth code-splitting for startup, but interaction work should be addressed first.
- CSS has no containment or compositor hint on `.jigsawCanvas`. A compositing hint may help pan transforms, but it should be validated with layer/memory traces; promoting a very large SVG subtree can increase GPU memory.

## Verification Plan

Add a repeatable production performance harness rather than relying on unit timing:

- Mobile viewport and touch events.
- 30, 80, 200, and 500-piece plane puzzles.
- Drag, one-finger pan, and pinch samples.
- No peer, one remote peer, and several remote peers.
- A 10-minute cursor/presence soak that asserts bounded ephemeral-store and dedupe cardinality.
- DOM node count, JS heap trend, long tasks, and event-to-next-frame latency.

Suggested initial budgets under the same 4x CPU-throttled harness:

- 80 pieces: p95 move-to-rAF below 16.7 ms.
- 200 pieces: p95 below 25 ms with no long task during steady drag.
- 500 pieces: p95 below 33 ms, or explicitly classify 500 pieces as unsupported on mobile until it can meet that budget.

Then capture Chrome Remote Debugging traces on the actual Pixel for at least an 80-piece and 200/500-piece game. Verify that the optimized trace no longer spends steady-state drag time rebuilding minimap paths, board projections, or React elements for unaffected pieces.

## Open Questions

1. Which exact Pixel model, Android version, browser/version, refresh rate, and battery-saver state show the issue? Thermal throttling and device generation materially affect the breakpoint.
    - pixel 7a, normal battery mode
2. Which puzzle size was laggy: 30, 80, 200, 500, or an advanced custom count?
    - 77 pieces
3. Which interaction is laggy: dragging a piece, panning, pinching, the drop/snap moment, initial game load, or all of them?
    - all of them
4. Does the lag worsen over time or with more peers? A time-dependent slowdown would strongly implicate the current cursor/ephemeral accumulation path.
    - didn't check
5. Was this a public or private game, how many peers were connected, and were other players moving their pointers/pieces?
    - public, 2 peers, no external movement
6. Was the image the stock swirl, a preset/catalog image, or a custom upload? What were the image dimensions?
    - catalog image
7. Were preview mode or sub-boards open? Both add rendering work and should be represented in the reproduction if used.
    - 1 subboard, no preview
8. Is 500-piece mobile support a hard product requirement, or can mobile initially cap/default to 200 while the renderer is optimized?
    - users get to choose how many pieces they want
9. Should the performance target be smooth 60 Hz interaction, or must 90/120 Hz Pixel displays also be supported?
    - 60hz is ok
