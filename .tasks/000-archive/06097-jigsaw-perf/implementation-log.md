# Implementation Log: Jigsaw Strangers Mobile Performance

## 2026-07-14

### Baseline audit

- Started implementation from `plan.md`; unrelated block-editor worktree changes are being left untouched.
- Confirmed adjacent task `06096-jigsaw-cursors` already moved cursor publication from raw pointer movement to completed board/sub-board moves and added corresponding unit/protocol/peer coverage.
- Found the remaining Phase 2 gaps still present: cursor messages use unique IDs and a 50 ms throttle, local cursors enter React social state, social `seenIds` is permanent, the core ephemeral store only prunes when `sweep` is called manually, and mesh ephemeral batch dedupe is an unbounded `Set`.
- Physical Pixel 7a trace collection and thermal validation require the target device and will be tracked separately from local automated verification.

### Phase 1: production performance harness

- Added `playwright.jigsaw-strangers-performance.config.ts` and `npm run test:perf:jigsaw-strangers`; the suite builds and previews the production Jigsaw Strangers bundle on its own port and is isolated from correctness e2e tests.
- The harness uses a 412x915 viewport, DPR 2.625, touch input, a Pixel 7a user agent, 4x CDP CPU throttling, two browser contexts, an 80-piece public catalog game (the deterministic preset nearest the reported approximately 77-piece case), and one open sub-board.
- Routed a local deterministic 1600x1200 catalog SVG so transfer timing is separated from catalog processing and atlas CPU work.
- Added repeated event-to-rAF collection for piece drag/drop, main-board pan/pinch, sub-board pan/pinch, and sub-board panel move/resize, plus Long Task API, DOM/SVG counts, CDP heap usage, resource timing, and User Timing output.
- Added lightweight `jigsaw:atlas-generation`, `jigsaw:persistence-save`, and `jigsaw:persistence-load` measures and a `data-atlas-ready` board signal.
- Results are written as JSON and Markdown Playwright attachments under `test-results`; no volatile benchmark output is used as a correctness fixture.
- Harness issue/workaround: responsive mobile headers keep lobby/source/peer status text attached but hidden behind the Jigsaw menu. Shared test helpers now support attached-status readiness while retaining visible-status assertions by default; the second browser successfully joining proves public listing.
- Verification: `npm run build:jigsaw-strangers` passed. A one-sample production harness smoke run passed with the expected 80 pieces, two peers, and open sub-board. Baseline output reported 793 DOM elements, 8.3 MiB used JS heap, and a 39.6 ms mixed piece move/drop p95; the summary was then corrected to report steady pointer moves separately from drop/snap pointerup.
- Remaining harness limitation: a deterministic pre-connected fixture is still needed for a distinct connected-component drag sample. JavaScript evaluation and GPU memory remain trace-only measurements, and real-network/thermal checks remain manual.

### Phase 2: bounded cursor and transport state

- Preserved the adjacent task's completed-move-only cursor flow and removed the obsolete 50 ms completed-move throttle.
- Cursor messages now use stable replaceable IDs (`jigsaw-cursor:<actor>`); chat/profile/presence retain unique event IDs.
- Local cursor messages publish directly to peers without entering local React social state. Remote cursor state replaces per actor even when the stable ID is unchanged, so a fast second completed move is not discarded.
- Replaced permanent social dedupe growth with a 512-entry FIFO bound for non-cursor events; chat history remains capped at 100 and cursor count remains proportional to actors.
- The core ephemeral store now prunes expired records and all indexes during sustained adds, schedules live stale/expired subscriber transitions, and exposes cardinality stats for regression tests.
- Replaced mesh ephemeral forwarding's unbounded `Set` with a 2,048-entry/60-second recent-batch cache. Full serialized batch content is the dedupe key so exact replays are rejected while updated stable-ID cursor batches still forward. Local publications are seeded into the cache to reject loops.
- Added a ten-minute social soak, sustained unique/replacement ephemeral cardinality test, automatic transition test, and mesh replay/TTL/cap coverage.
- Verification passed:
    - `packages/core`: `src/ephemeral.test.ts` (9 tests).
    - `examples/react-crdt`: social protocol/state and mesh helper suites (19 tests).
    - `JigsawStrangersPlaying.test.tsx` (14 tests).
    - `npm run build:jigsaw-strangers`.

### Phase 3: stable minimap layer

- Precomputes each piece's minimap SVG path and fill once per board artifact.
- Added a memoized stable piece layer and a separate transient active-piece layer. Stable paths use the drag-free base projection, while only active component paths receive per-frame positions.
- Viewport rectangle and torus/Mobius cut indicators remain independent, and recenter/input behavior is unchanged.
- Added a focused DOM test proving viewport pan preserves stable path nodes and repeated drag positions update only the active layer.
- Encountered a pre-existing projection-test mismatch: the default initial board is 80 pieces, but one artifact assertion still expected 12. Updated the stale assertion to the actual current default; the full 151-test projection suite then passed.
- Verification passed:
    - `JigsawMinimap.test.tsx` (1 test).
    - `jigsaw.test.ts` (151 tests).
    - `npm run build:jigsaw-strangers`.
    - One-sample production harness smoke: steady piece drag p95 0.8 ms, drop 52.1 ms, 795 DOM elements, and 8.2 MiB used JS heap. This is a smoke result, not a statistically valid before/after comparison; default multi-sample runs remain the acceptance source.

### Phase 4: stable projection and scheduled drag overlay

- Extended `projectJigsawBoard` to accept a supplied `PuzzleLayout` and an `activeOnly` mode.
- `JigsawBoard` now keeps one base projection tied to CRDT state/artifacts/local staging, reuses the already memoized layout, and computes per-frame projection maps only for the active connected component (including torus/Mobius copies and sub-board destinations).
- Main/surface/outer/unplaced render selection uses stable base maps for inactive pieces and active-only maps for dragged pieces. Sub-board maps clone only affected boards, removing the component from its base board and adding it to the transient destination without duplicating it.
- Inactive piece inputs remain based on the stable projection; minimap and move-animation inputs also remain stable during drag.
- Raw drag pointer moves now retain only the latest event and schedule at most one React drag update per animation frame. Pointerup/cancel/unmount cancel pending work; pointerup still calculates the drop directly from its final coordinates.
- Drop/snap continues to read `editor.latest()` and build one fresh projection before candidate/patch generation, preserving remote concurrency correctness.
- Added supplied-layout and active-only projection coverage for plane, torus, and Mobius boards; existing sub-board projection tests continue to pass.
- Verification passed:
    - Projection plus minimap suites (155 tests).
    - `npm run build:jigsaw-strangers`.
    - One-sample production harness smoke: steady piece drag p95 1.0 ms and drop 61.5 ms. Drop remains within the initial 100 ms gate in this smoke sample; multi-sample acceptance remains pending final verification.

### Phase 5: gesture isolation and sub-board persistence

- Main-board mouse pan and touch pan/pinch now retain only the latest work and commit at most once per animation frame, flushing the final work on pointer removal/end.
- Main touch viewport refs are updated with scheduled values so pointer add/remove transitions and cursor coordinate transforms observe the latest gesture state.
- Standard main/sub-board piece SVGs no longer receive per-frame zoom as `renderScale`; `vector-effect="non-scaling-stroke"` keeps ordinary borders stable. Jump-flight rendering retains its explicit scale.
- Sub-board pan/pinch, panel movement, and resize use a shared latest-work frame scheduler with final synchronous flush. Live sub-board viewport values are mirrored into the dock ref so pinch-to-pan transitions retain the correct start state.
- Debounced sub-board local UI persistence to 150 ms in solo and Strangers hosts, with page-hide/hidden-visibility flushing for durability.
- Extended the production harness to count sub-board local-storage writes and assert they remain bounded relative to gesture samples.
- Verification passed:
    - Focused sub-board navigation/pan/pinch/resize/move/reload Playwright test.
    - Jigsaw Strangers playing and minimap component suites (15 tests).
    - `npm run build:jigsaw-strangers`.
    - One-sample production harness smoke: main pan p95 0.7 ms, main pinch 1.5 ms, sub-board pan 1.7 ms, sub-board pinch 0.8 ms, panel move 0.7 ms, and resize 0.2 ms.

### Phase 6: atlas setup and persistence

- Instrumented source decode/canvas creation and atlas draw/encode/object-URL/first-paint stages separately, and added artifact write/delete counts to persistence-save measures.
- Removed the eager procedural fallback for artifact-backed catalog games. The board now waits for the catalog artifact to decode instead of building a large stock canvas and atlas that are immediately discarded.
- Plane boards reuse the catalog source URL directly; wrapped torus/Mobius boards retain atlas generation. This removed a measured redundant 62-69 ms PNG encode from the standard mobile path. Atlas backing scale is also capped by source resolution and device-aware canvas pixel limits.
- Persistence saves are serialized per game, continue after an earlier rejected save, and compare the artifact manifest in the same IndexedDB transaction. Ordinary move saves update only the game record; artifact rows are rewritten only when the manifest changes.
- Added persistence coverage for unchanged and changed manifests, serialized rapid saves, and recovery after an earlier failed save.
- Issue/workaround: persisted plane artifacts normalize by omitting `surface: 'plane'`. The initial direct-source predicate required the explicit value and still encoded an atlas; the production harness exposed it, and the predicate now treats every non-torus/non-Mobius board as plane.
- Verification passed:
    - Private persistence suite (14 tests), projection suite (155 tests), and minimap component test.
    - `npm run build:jigsaw-strangers`.
    - One-sample production harness: plane atlas generation 0.0 ms with source reuse, atlas first paint 0.8 ms, source decode 20.1 ms, source canvas 3.4 ms, and no artifact writes on subsequent move saves. Board-visible-to-atlas-ready fell to 98.8 ms; steady interaction results remained within the earlier gates.
- Remaining measured startup issue: the production entry chunk is 876.95 kB (225.86 kB gzip), above Vite's generic 500 kB warning. Home readiness is 681 ms under the 4x CPU harness and immediate saved-game resume shares the board path, so route splitting was not introduced without a demonstrated startup regression.

### Phase 7: 200/500-piece scaling

- Parameterized the production harness for the 30, 80, 200, and 500 size targets. It now records both the requested target and the actual generated grid count.
- Issue/workaround: catalog aspect ratio makes the closest large/huge grids 192 and 494 pieces. The first 200-target run failed because the guest helper looked for a literal 200-piece lobby heading; the board now exposes its actual piece count and the harness uses that count for peer assertions.
- 192-piece post-correctness smoke: 1,803 DOM elements, 192 piece and minimap nodes, 38.4 MiB used JS heap, 6.29 s create-to-board-visible, 63.8 ms drop, and worst steady interaction p95 2.7 ms (main pinch). This clears the 25 ms scaling gate.
- 494-piece post-correctness smoke: 4,521 DOM elements, 494 piece and minimap nodes, 48.8 MiB used JS heap, 17.81 s create-to-board-visible, 136.9 ms drop, and worst steady interaction p95 3.4 ms (main pinch). Steady rendering clears the 33 ms scaling gate, so offscreen culling/canvas rendering was not introduced.
- Remaining scale issues: the 494-piece creation run recorded an 8.57 s maximum long task before interaction, and its drop exceeds 100 ms. The optimized steady renderer scales, but large-puzzle generation/initial projection and drop/snap remain separate CPU owners that need worker/progressive generation and/or indexed snap work before 500-piece creation/drop can be considered responsive on throttled mobile CPU. The plan's stable-renderer escalation was intentionally not used for these non-steady costs.
- These are single-sample scale diagnostics; the final 80-piece acceptance run uses repeated samples, and physical GPU/renderer-memory validation remains unavailable locally.

### Phase 8: final verification

- Hardened the performance drag sample to require visible piece displacement before pointerup. Also alternated repeated pan/pinch/panel gestures so samples return near the same scene instead of progressively panning all pieces offscreen.
- Final-suite bug found/fixed: a fast pointer move could observe the pre-pointerdown React closure, so drag routing now uses a synchronously updated latest-drag ref. More importantly, the plane transient layer read only `activeOuterPlacedPositions`; an unplaced active piece therefore disappeared during drag. Plane rendering now reads the active projection's combined main-board map. The focused invite regression and full peer suite pass.
- Removed a redundant `structuredClone(game)` immediately before IndexedDB's own structured clone. In the repeated 80-piece run, unchanged-artifact save measures fell from approximately 101-105 ms to 21-36 ms and drop p95 fell from 103.9 ms to 37.4 ms.
- Focused unit/component verification passed:
    - Core ephemeral store: 9 tests.
    - Projection, minimap, playing UI, social protocol/state, mesh sync/session/persistence, private game/persistence, and Strangers app: 264 tests.
    - Encountered three stale title assertions that predated the performance work (old 12-piece rectangular default and titles omitting Voronoi); updated them to the canonical current artifact titles.
- Browser verification passed:
    - Existing solo jigsaw suite: 14 tests.
    - Existing Jigsaw Strangers invite/public peer suites: 12 tests, including catalog move replication, refresh/rejoin, public resume, and private reconnect flows.
- Production build passed as part of the final performance runs. `git diff --check` passed.
- Tooling issue/workaround: `prettier` is not installed in this package, and `npm exec prettier` attempted a blocked registry lookup. No dependency was added; TypeScript/build validation and `git diff --check` were used for the touched files.
- Final production measurements under the automated Pixel-like 4x CPU harness:
    - 30 pieces, one sample: steady p95 at or below 1.1 ms, drop 25.4 ms, 345 DOM elements, 15.5 MiB heap.
    - 80 pieces, five repeated interaction samples: drag 0.4 ms p95, main pan 0.8 ms, main pinch 1.2 ms, sub-board pan/pinch 0.7 ms, panel move 0.5 ms, resize 0.3 ms, and drop 37.4 ms. Atlas generation reused the source at 0.0 ms, first paint was 0.6 ms, DOM count was 795, and heap was 8.6 MiB. The six long tasks were confined to startup/setup; none occurred during the measured interaction period.
    - 192 and 494 actual pieces: steady interaction gates pass as recorded in Phase 7; 494-piece startup/drop limitations remain.
- Automated-environment limitations carried to rollout: no physical Pixel 7a was available for Chrome trace, GPU/renderer memory, real-network, thermal-soak, DPR screenshot comparison, or normal-battery validation. A deterministic pre-connected fixture is still needed for a separately labeled connected-component drag sample.
- No benchmark JSON/Markdown output was committed; Playwright writes it only under ignored `test-results`. No rollout commit was created because this implementation was requested in the existing dirty worktree rather than as a commit series.
