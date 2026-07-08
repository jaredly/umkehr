# Plan M1.4 Implementation Log

## 2026-07-05

- Created `JigsawBoard.tsx` by mechanically extracting the board viewport, piece rendering, minimap, drag, pan, zoom, and snap behavior from `JigsawPanel.tsx`.
- Rebuilt `JigsawPanel.tsx` as a demo wrapper that owns preview visibility, local unplaced-piece layout, clue request state, and header actions.
- Added exported board-local layout helpers so wrappers can own opaque local layout state and trigger reshuffles.
- Added a local no-op/capture `SyncedTransport` for private local play before PeerJS mesh work lands.
- Updated `JigsawStrangersPlaying` to load saved artifacts before rendering, mount the jigsaw CRDT provider, render `JigsawBoard` directly, and save local CRDT history changes back to IndexedDB.
- Added product-mode board sizing CSS so the board fills the playing screen below the product header.
- Updated strangers app tests to assert the real board viewport, product-owned controls, and absence of demo-only controls.
- Added a persistence test that applies a local clue edit and reloads the private game to verify saved CRDT history advances.
- Verified focused tests:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- Verified build:
  - `cd examples/react-crdt && npm run build:jigsaw-strangers`

## Workarounds / Issues / Bugs

- Local transport intentionally does not network or replay updates; it only provides a local actor/clock and optional publish callback for M1.4.
- Persistence currently saves every provider history change immediately. No debounce was added because the plan allowed keeping this simple unless testing/manual use shows write pressure.
- Complex pointer drag persistence is not yet covered by a browser-style interaction test; focused tests will cover rendering and provider-save plumbing where feasible.
- Rendering the real board in jsdom exposed missing `ResizeObserver` and `window.matchMedia`; `JigsawBoard` now has defensive fallbacks for both.
- The local edit persistence test also exposed missing jsdom Web Animations APIs; piece move animation is now skipped if `animate` / `getAnimations` are unavailable.
- The build prints `Error connecting to agent: Operation not permitted` before running, but TypeScript and Vite completed successfully.
