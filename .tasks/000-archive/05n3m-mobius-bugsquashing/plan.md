# Plan: Jigsaw Board Projection Cleanup

## Goal

Simplify and standardize `examples/react-crdt` jigsaw board architecture so rendering, dragging, snapping, and minimap state all derive from one shared projection of the board.

Key decisions from `research.md`:

- Do not support legacy Mobius boards without `mobiusPairs`.
- Remove `flip` from active paired-Mobius behavior if feasible.
- Keep jigsaw CRDT-only.
- A piece that is not visible should not be a snap target; visible pieces should be snappable.
- Solved progress should count canonical explicit connections, not effective virtual Mobius connections.
- Local unplaced positions should remain snappable.
- Snap calculations should use the same projection that was rendered on the preceding frame.

## Phase 1: Lock Current Behavior With Projection Tests

Before moving code, add pure tests that describe the current intended projection behavior.

Files:

- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- `examples/react-crdt/src/apps/jigsaw/testdata/*.json`

Tasks:

- Add tests for the desired render/snap equivalence:
  - visible placed surface pieces are snap targets for surface drops.
  - visible placed outer pieces are snap targets for outer drops.
  - visible unplaced local pieces are snap targets.
  - suppressed paired Mobius mates are neither rendered nor snappable.
- Add tests for the formal projection invariant:
  - a projection built for render exposes the same maps used by snap search.
  - drop/snap code does not rebuild a different layout authority path from raw state.
- Extend existing Mobius fixture tests to assert both render eligibility and snap eligibility for the same pieces.
- Keep canonical progress expectations unchanged:
  - progress count uses `validConnections(board, state.connections).length`.
  - virtual Mobius connections remain layout-only.

Verification:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
```

## Phase 2: Add A Pure Board Projection API

Introduce one projection layer in `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`.

Target shape can evolve, but the function should provide a single source of truth for render and snap maps:

```ts
type JigsawBoardProjection = {
    layout: PuzzleLayout;
    render: {
        surface: Map<number, ProjectedPiece>;
        outerPlaced: Map<number, ProjectedPiece>;
        unplaced: Map<number, ProjectedPiece>;
        all: Map<number, ProjectedPiece>;
    };
    snap: {
        plane: Map<number, Coord>;
        surface: Map<number, Coord>;
        outer: Map<number, Coord>;
    };
    minimap: Map<number, Coord>;
};

type ProjectedPiece = {
    piece: number;
    position: Coord;
    space: ComponentPlacementSpace | 'unplaced';
    derived: boolean;
    authorityPiece?: number;
    component?: number;
};
```

Inputs:

- `board`
- persisted `state`
- `localPositions`
- optional `positionVersions`
- optional active drag projection
- surface size / minimap normalization inputs if needed

Rules:

- Render and snap maps must be derived together.
- If a piece is omitted from render maps because it is suppressed, omit it from snap maps too.
- Include local unplaced positions in snap maps.
- Avoid redundant placement encoding: `ProjectedPiece.space` should be the single source of truth, with `'unplaced'` representing local staged pieces.
- Use `buildPuzzleLayout()` internally so existing component and authority logic remains centralized.
- Preserve the existing outer/surface/plane placement semantics.
- Preserve Mobius pair authority and full-loop horizontal locking.

Refactor targets to move behind the projection API:

- `shouldRenderLayoutPiece()`
- render-map filtering currently in `JigsawPanel.tsx`
- `positionsForSnap()` or its replacement
- minimap position normalization currently in `JigsawPanel.tsx`

Verification:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
```

## Phase 3: Make `JigsawPanel` Consume Projection

Replace local map assembly in `JigsawPanel.tsx` with the new projection output.

Files:

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`

Tasks:

- Replace these local `useMemo` maps with projection fields:
  - `renderedSurfacePlacedPositions`
  - `renderedOuterPlacedPositions`
  - `renderedUnplacedPositions`
  - `renderedPositions`
  - `minimapPositions`
- Ensure active drag state is passed into projection rather than overlaid separately in several places.
- Ensure `placedPieces` comes from projection/render eligibility or from canonical layout state consistently.
- Keep `solvedConnections` canonical:
  - do not count virtual Mobius connections.
- Keep snapshot export unchanged, including `positionVersions`.
- Keep diagnostics, but update them to log projection maps rather than independently built maps.

Important invariant:

- On pointer-up, use the latest rendered projection if still valid for the current state/drag, or rebuild exactly the same projection function with the latest state and metadata. Do not call an alternate snap-position collector.

Verification:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
npm exec tsc -- -p examples/react-crdt/tsconfig.json --noEmit
```

## Phase 4: Move Drag Projection Into Pure Logic

Move drag-specific board semantics out of `JigsawPanel.tsx`.

Current local helpers to extract or replace:

- `positionsForDrag()`
- `lockedSurfaceDragPositions()`
- `withPairedDragPositions()`
- `draggedPiecesForDrop()`
- `dropAuthorityPiece()`
- `draggedMobiusPairsOutsideSurface()` usage around active components

Target API:

```ts
type JigsawDragProjection = {
    positions: Map<number, Coord>;
    draggedPieces: Set<number>;
    authorityPiece: number;
    renderSpace: 'outer' | 'surface';
    snapSpace: ComponentPlacementSpace;
};
```

Tasks:

- Keep pointer coordinate conversion in `JigsawPanel.tsx`; it is UI/viewport logic.
- Move board-space drag math into `jigsaw.ts`.
- Preserve paired Mobius behavior:
  - surface drags derive visible paired mates.
  - outside drops suppress paired mates unless they are real connected component members.
  - mirrored-side snaps can choose the mirrored concrete piece as authority.
  - full-loop Mobius components remain horizontally locked during drag.
- Add direct unit tests for drag projection.
- Feed drag projection into the board projection API from Phase 2.

Verification:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
npm exec tsc -- -p examples/react-crdt/tsconfig.json --noEmit
```

## Phase 5: Remove Legacy Mobius And `flip` From Active Paths

Since legacy Mobius artifacts are not required, remove or quarantine old non-paired behavior.

Files:

- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/schema.ts`
- `src/jigsaw/generate.ts`
- `src/jigsaw/types.ts`

Tasks:

- Remove non-paired Mobius branches:
  - `board.surface === 'mobius' && !isPairedMobiusBoard(board)` layout handling.
  - `mobiusDisplayPositions()` if it becomes unused.
  - old parity/orientation behavior that only supported implicit flipped Mobius layout.
  - old `mobiusPieceCopiesForRender()` path if paired rendering no longer needs it.
  - `mobiusSurfaceForOuterPosition()` if only old flipped outer rendering uses it.
- Keep artifact normalization strict:
  - Mobius board artifacts must include valid symmetric `mobiusPairs`.
- Attempt to remove active `flip` use:
  - remove writing `flip` for new jigsaw positions if no current board path needs it.
  - keep schema tolerance only if old state may contain it, but ignore it in active paired-Mobius projection.
  - if `flip` can be removed from `Coord` without breaking migrations/tests, remove it. Otherwise mark it as legacy-tolerated data.
- Update tests that referred to legacy flip behavior.

Verification:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts src/jigsaw/index.test.ts
npm exec tsc -- -p examples/react-crdt/tsconfig.json --noEmit
```

## Phase 6: Make The CRDT-Only Requirement Explicit

Jigsaw should stay CRDT-only.

Files:

- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/lib/appRegistry.ts`
- `examples/react-crdt/src/lib/solo/SoloApp.tsx`
- routing/smoke tests as needed

Tasks:

- Ensure app registration or routing makes the unsupported-mode behavior explicit.
- Keep local-first/server/peer CRDT modes enabled.
- Keep Solo/history mode blocked for jigsaw.
- Centralize the metadata extraction boundary:

```ts
type PositionAuthorityContext =
    | {kind: 'versioned'; positionVersions: Map<number, string>}
    | {kind: 'fallback'};
```

- Use `kind: 'versioned'` in CRDT-backed UI paths.
- Use fallback only in pure tests, old snapshots, or intentionally metadata-free utilities.
- Add a unit or smoke test that verifies Solo mode does not mount the jigsaw editor.

Verification:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
cd examples/react-crdt && npm run test:e2e -- tests/smoke/app-routing.spec.ts
```

## Phase 7: End-To-End Regression And Cleanup

After the projection refactor, run the focused and broad checks.

Required checks:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts src/jigsaw/index.test.ts
npm exec tsc -- -p examples/react-crdt/tsconfig.json --noEmit
cd examples/react-crdt && npm run test:e2e -- tests/smoke/jigsaw-solo.spec.ts
cd examples/react-crdt && npm run test:e2e -- tests/smoke/app-routing.spec.ts
```

Optional broader checks:

```sh
npm run build
npm test
```

Known caveat from prior implementation notes:

- Full `npm test` previously had unrelated `examples/block-rich-text` UI/performance failures. If those still fail, record them separately and confirm no jigsaw failures are present.

Cleanup:

- Remove unused exports from `jigsaw.ts`.
- Remove stale Mobius diagnostic fields that only supported old split maps.
- Update comments to describe projection invariants.
- Keep `.tasks/mobius-bugs.md` and snapshot fixtures as historical regression context.

## Implementation Notes

- Prefer moving behavior behind pure helpers before changing semantics.
- Keep changes small enough that each phase can be verified independently.
- Do not change persisted state shape unless tests show `flip` can be removed safely.
- Do not alter board generation except to delete unused legacy code.
- Preserve exported snapshot compatibility for current version-2 snapshots with `positionVersions`.
