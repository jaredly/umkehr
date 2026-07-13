# Research: Jigsaw Board Architecture and Mobius Layout

## Goal

Review the `examples/react-crdt` jigsaw board architecture after the recent positioning, rendering, and snapping fixes, with special attention to whether the Mobius layout has too many competing representations of pieces and positions.

This is a research note only. I did not change implementation code.

## Reviewed Scope

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawMinimap.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/schema.ts`
- `src/jigsaw/generate.ts`
- `src/jigsaw/types.ts`
- `.tasks/05mh5-jigsaw-rearch/research.md`
- `.tasks/05mh5-jigsaw-rearch/implementation-log.md`
- `.tasks/mobius-bugs.md`

## Executive Summary

The current architecture is much healthier than the pre-paired-Mobius design described in `.tasks/05mh5-jigsaw-rearch/research.md`. The core model now uses explicit Mobius paired pieces, virtual paired connections, version-aware pair authority, and focused regression tests. That was the right direction.

The remaining complexity is mostly in the boundary between pure layout and UI orchestration. The code still has several partially overlapping position projections:

- persisted sparse positions in CRDT state,
- CRDT metadata-derived position versions,
- component-expanded layout positions,
- paired Mobius derived positions,
- drag-preview positions,
- snap-search positions,
- outer/surface render maps,
- minimap-normalized positions,
- viewport and sub-viewport pointer coordinates.

Some of those representations are legitimate. A collaborative jigsaw board needs sparse persisted anchors, derived connected-component positions, and transient drag positions. The problem is that the conversion rules are scattered across `JigsawPanel.tsx` and `jigsaw.ts`, so rendering, snapping, and drag finishing can drift. The recent bugs in `.tasks/mobius-bugs.md` are examples of that drift: snap detection rebuilt a different embedding than render, or rebuilt with different authority metadata.

The best next architectural step is not a full rewrite. It is to introduce one explicit "board projection" layer in `jigsaw.ts` that produces all renderable and snappable views from the same inputs. `JigsawPanel.tsx` should mainly handle events, viewport math, and JSX, not decide which layout positions are authoritative for each downstream consumer.

## Current Architecture

### Immutable Board Artifact

`src/jigsaw/generate.ts` owns reusable puzzle generation. It produces concrete piece geometry:

- `imageSize`: source image coordinate space.
- `surfaceSize`: visible surface size; for Mobius this is half the source image height.
- `pieces`: concrete pieces with `center`, `bounds`, `mask`, and neighbor relations.
- `surface`: omitted for plane, otherwise `torus` or `mobius`.
- `mobiusPairs`: symmetric pair map for Mobius boards.

For Mobius, generation now intentionally doubles the concrete rows and pieces. A "12 piece Mobius" title means 12 visible surface pairs, but the board artifact contains 24 concrete pieces. `artifacts.ts` hides some of that by using `titlePieceCount()` for UI titles.

This layer is relatively clean. The paired-piece model moved the topology out of implicit flip/orientation propagation and into explicit artifact metadata.

### Persisted CRDT State

`schema.ts` persists only:

```ts
type JigsawState = {
    positions: Record<string, Coord>;
    connections: Record<string, number>;
};

type Coord = {
    x: number;
    y: number;
    outer?: boolean;
    flip?: {x: boolean; y: boolean};
};
```

This sparse state is a good fit for CRDT editing. It avoids writing every derived piece position after each snap and lets `connections` determine component structure.

The main concern is that `Coord` is doing too much:

- plain `{x, y}` can mean plane position, torus surface position, or Mobius surface position;
- `outer: true` switches coordinate spaces for torus/Mobius boards;
- `flip` remains in the persisted type, but paired Mobius boards no longer use old parity-based flip semantics for layout.

The persisted shape is probably worth keeping for compatibility, but internal code should avoid passing raw `Coord` around once the placement space has been classified.

### CRDT Metadata

`JigsawPanel.tsx` reads `editor.useCrdtMeta(editor.$.positions)` when available and extracts per-piece position timestamps with `positionVersionsFromMeta()`.

This metadata is not optional for correct Mobius authority in collaborative mode. If both sides of a Mobius pair, or both components containing a pair, have concrete persisted positions, timestamp order chooses the authoritative side. Without metadata, layout falls back to deterministic tie-breaks.

The product decision in the implementation log says jigsaw was disabled in Solo mode because paired Mobius authority relies on CRDT metadata. That is coherent, but it should remain documented as a product/runtime invariant: jigsaw is no longer a pure history-editor app unless the editor exposes position metadata.

### Pure Layout

`jigsaw.ts` owns most of the board math:

- connection validation and canonical keys,
- virtual Mobius paired connections,
- connected components,
- component anchors,
- component-expanded positions,
- component/piece placement spaces,
- Mobius pair authority and derived pair positions,
- snap candidate generation,
- snap-position collection,
- torus/Mobius coordinate helpers,
- unplaced-piece arrangement.

`buildPuzzleLayout()` is the key pure function. It returns `PuzzleLayout`:

```ts
type PuzzleLayout = {
    connections: ValidConnection[];
    components: number[][];
    pieceToComponent: Map<number, number>;
    depths: Map<number, number>;
    anchors: Map<number, number>;
    positions: Map<number, Coord>;
    componentSpaces: Map<number, ComponentPlacementSpace>;
    pieceSpaces: Map<number, ComponentPlacementSpace>;
};
```

This is the right center of gravity, but it currently stops one step too early. The returned `positions` map is not a complete consumer-ready projection. Consumers still need to call `shouldRenderLayoutPiece()`, `positionsForSnap()`, `draggedMobiusPairsOutsideSurface()`, `mobiusDisplayPoint()`, `canonicalTorusPoint()`, and render-space-specific filtering.

That is where duplicated representations continue to appear.

### React Panel

`JigsawPanel.tsx` is large, about 2255 lines. It currently owns:

- CRDT value reads and dispatch,
- metadata extraction,
- layout creation,
- local unplaced layout state,
- viewport, zoom, pan, and torus/Mobius sub-pan,
- pointer coordinate conversion,
- drag state and drag projection,
- snap search on drop,
- render map construction,
- minimap map construction,
- canvas image rendering and Mobius wrapping,
- state snapshot download,
- diagnostics logging.

The biggest architecture smell is not just file size. It is that `JigsawPanel.tsx` is constructing board semantics from raw layout output:

- `renderedSurfacePlacedPositions`
- `renderedOuterPlacedPositions`
- `renderedUnplacedPositions`
- `renderedPositions`
- `minimapPositions`
- `dragPositions`
- `allPositions` for snap

Each map has different filtering and normalization rules. Several are correct only because they duplicate the same Mobius authority and space assumptions in slightly different ways.

## Mobius Layout Model

The current paired-Mobius model has these core rules:

1. Mobius boards contain full-image concrete pieces.
2. `mobiusPairs` maps each visible front-side piece to its back-side concrete mate.
3. A concrete position on one side can derive the paired side through `mobiusPairPosition()`.
4. An explicit connection derives a virtual paired connection via `effectiveConnections()`.
5. Back-side snaps canonicalize to the front-side connection key with `canonicalMobiusConnectionKey()`.
6. Surface authorities render both paired pieces at rest.
7. Outer authorities usually suppress the derived paired piece, unless both pieces are real members of the same connected component.
8. Position versions pick the authoritative pair/component when persisted state contains stale positions from previous moves.

Those rules are reasonable and well covered in `jigsaw.test.ts`.

The fragile part is that they are not expressed as one projection contract. For example:

- `buildPuzzleLayout()` may include derived pair positions.
- `shouldRenderLayoutPiece()` decides which of those positions are visible.
- `positionsForSnap()` may rebuild an alternate outer or surface embedding from persisted anchors.
- drag preview uses `positionsForDrag()`, `withPairedDragPositions()`, and `lockedSurfaceDragPositions()`.
- minimap creates a separate normalized map, including special Mobius display conversion.

Each caller is answering the same question in a slightly different context: "what position should this piece have in this board space, and is it visible/actionable?" That question deserves a first-class data structure.

## What Is Working Well

- The persisted state is intentionally small and collaboration-friendly.
- Board generation is reusable and separated from React gameplay behavior.
- Explicit Mobius pairs are a major simplification over the old implicit flip model.
- `positionVersions` are passed into layout, making live render and drop paths capable of agreeing.
- Unit coverage is unusually strong for the complicated cases:
  - paired position derivation,
  - virtual paired connections,
  - canonical paired snap keys,
  - stale paired positions,
  - component-version authority,
  - outer suppression,
  - full-loop horizontal locking,
  - exported Mobius snapshot snap regressions.
- The snapshot export including `positionVersions` is a useful debugging tool and should stay.

## Main Risks

### 1. Render and Snap Can Still Diverge

`positionsForSnap()` exists because raw layout positions are not always sufficient for drop detection. That is a warning sign. Snap search sometimes needs the same component in an alternate embedding from the one chosen for render.

That behavior may be necessary, but it should be explicit in a projection result:

- renderable positions,
- snappable positions for `surface`,
- snappable positions for `outer`,
- persisted authority source for each component or pair.

Right now those are rebuilt piecemeal.

### 2. `Coord` Encodes Space Implicitly

The same shape represents many concepts:

- image point,
- board-canvas point,
- surface point,
- outer table point,
- Mobius logical point,
- Mobius display point,
- drag pointer point,
- persisted position with optional flags.

Type aliases do not separate these. The code relies on function names and caller discipline. That is probably why bugs presented as positioning/rendering/snapping mismatches rather than obvious type errors.

### 3. Mobius Compatibility Branches Add Confusion

There are still non-paired Mobius branches:

- `board.surface === 'mobius' && !isPairedMobiusBoard(board)` in layout,
- `mobiusDisplayPositions()`,
- old parity/flip helpers,
- `mobiusPieceCopiesForRender()`,
- `mobiusSurfaceForOuterPosition()`.

Current artifact normalization requires `mobiusPairs` for Mobius boards, and generation always provides it. If legacy non-paired Mobius boards are not supported, these branches should be removed. If they are supported, the compatibility boundary should be explicit and isolated.

### 4. `JigsawPanel.tsx` Owns Too Much Domain Logic

The panel should not need to know how to combine:

- active component filtering,
- derived Mobius pair suppression,
- outer versus surface spaces,
- minimap normalization,
- drag render-space selection,
- snap-space collection.

Keeping that logic in React makes it harder to unit test and easier for future UI changes to alter board semantics accidentally.

### 5. Authority Rules Depend On Runtime Capabilities

The architecture assumes CRDT metadata exists for correct paired authority. That assumption is defensible, but it is not encoded in the app type. The fallback deterministic rules are useful for tests and old snapshots, but they can be semantically different from live CRDT behavior.

## Recommended Direction

### 1. Introduce a Board Projection Layer

Add a pure function in `jigsaw.ts`, likely near `buildPuzzleLayout()`:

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
    visible: boolean;
    placed: boolean;
    derived: boolean;
    authorityPiece?: number;
    component?: number;
};
```

Exact names can differ, but the concept matters: one pure projection should produce the maps currently assembled across `JigsawPanel.tsx`.

Inputs should include:

- board,
- persisted state,
- local unplaced positions,
- active drag positions if any,
- active drag space,
- positionVersions.

`JigsawPanel.tsx` would then render the projection and use projection snap maps on drop.

### 2. Split Coordinate Types Internally

Keep persisted `Coord` for schema compatibility, but introduce internal types or branded aliases:

```ts
type ImagePoint = Coord;
type CanvasPoint = Coord;
type SurfacePoint = Coord;
type OuterPoint = Coord;
type MobiusLogicalPoint = Coord;
type MobiusDisplayPoint = Coord & {back: boolean};

type ClassifiedPosition =
    | {space: 'plane'; point: Coord}
    | {space: 'surface'; point: Coord}
    | {space: 'outer'; point: Coord; flip?: AxisFlip};
```

Even without TypeScript branding, explicit function signatures would make conversions easier to audit.

### 3. Demote Raw `Coord.outer` Checks

Centralize:

- `placementSpaceForPosition()`,
- `positionPoint()`,
- `surfacePosition()`,
- `outerPosition()`,
- flip normalization.

Then make higher-level code operate on `ClassifiedPosition` or projection entries. `position.outer === true` checks should be rare outside the classifier.

### 4. Remove Or Fence Legacy Non-Paired Mobius

Decide whether non-paired Mobius artifacts are supported.

If not supported:

- remove old non-paired branches,
- remove persisted `flip` handling from paired board paths,
- fail artifact normalization for Mobius boards without `mobiusPairs` as it already mostly does.

If supported:

- rename the legacy path explicitly, for example `legacyMobiusFlipLayout`,
- keep it out of paired-Mobius projection,
- add tests that prove the legacy path still loads/render if that matters.

### 5. Move Drag Projection Into Pure Logic

`positionsForDrag()`, `withPairedDragPositions()`, `draggedPiecesForDrop()`, and `dropAuthorityPiece()` are currently local to `JigsawPanel.tsx`, but they encode core Mobius semantics.

They should move into `jigsaw.ts` as tested helpers or into the proposed projection layer. The panel should provide pointer coordinates and receive projected dragged pieces.

### 6. Make Metadata Requirement Explicit

Add a small runtime/helper boundary for position versions:

```ts
type PositionAuthorityContext =
    | {kind: 'versioned'; positionVersions: Map<number, string>}
    | {kind: 'fallback'};
```

That makes tests and non-CRDT fallback behavior intentional. It also gives the UI a place to reject unsupported editor contexts if jigsaw should remain CRDT-only.

### 7. Keep Snapshot Fixture Tests

The exported Mobius fixtures in `examples/react-crdt/src/apps/jigsaw/testdata` are valuable because they capture real user states that pure synthetic tests might miss.

When projection is introduced, keep fixture tests that assert:

- the render projection matches the expected visible pieces,
- the snap projection contains the expected candidate positions,
- snap candidates still produce the same canonical connection keys.

## Suggested Refactor Sequence

1. Add pure tests that describe current projection behavior without changing behavior.
2. Extract render-map construction from `JigsawPanel.tsx` into a pure `projectJigsawBoard()` function.
3. Change `JigsawPanel.tsx` to consume that projection.
4. Move drag projection helpers into `jigsaw.ts` and test them directly.
5. Replace `positionsForSnap()` call sites with projection snap maps.
6. Remove or isolate non-paired Mobius branches.
7. Tighten internal coordinate types and reduce raw `Coord.outer` checks.

This sequence keeps the recent bug fixes intact while reducing future drift.

## Open Questions

- Do we still need to support any Mobius board artifact without `mobiusPairs`? If no, the legacy non-paired Mobius code can be deleted.
    - no we don't need to support legacy mobius
- Should `flip` remain in persisted `Coord` long term, or can it be treated as legacy-only data during artifact/state normalization?
    - if we can get rid of it, that would be great
- Is jigsaw intentionally CRDT-only now, or should plane/torus/non-Mobius boards still run in non-CRDT history contexts?
    - yeah let's keep it crdt-only
- Should projection expose derived paired pieces as `visible: false` entries, or omit them from render maps entirely and expose them only in snap/debug maps?
    - if they aren't visible, they also shouldn't be snap targets. if they are visible, they should be snappable as well
- Should `solvedConnections` count only explicit persisted canonical connections, or effective connections including virtual Mobius pairs? The current UI uses explicit valid connections; that matches the prior open-question answer of "canonical".
    - yeah canonical
- Should local unplaced positions be considered snappable on surface drops for all surface boards, or only for first-time pieces that are being dragged? The current snap maps include local positions broadly, which is convenient but a little loose semantically.
    - yes they should
- Do we want a formal invariant that every snap calculation uses the same projection object rendered on the preceding frame? That would prevent another render/drop authority mismatch.
    - yes

## Verification Notes

I did not run tests for this research-only pass. Existing notes report the relevant verification from the implementation work:

- `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts src/jigsaw/index.test.ts`
- `npm exec tsc -- -p examples/react-crdt/tsconfig.json --noEmit`
- `npm run test:e2e -- tests/smoke/jigsaw-solo.spec.ts` from `examples/react-crdt`
