# Research: Mobius Jigsaw Paired-Piece Rearchitecture

## Goal

Rework `examples/react-crdt` jigsaw Mobius behavior away from the current orientation/flip-based layout and toward explicit paired pieces.

For a full input image:

```text
12
34
56
78
```

the bottom half is still the back side of the top half after a left/right flip. The architectural change is that the board should contain pieces for the full image, then pair top-half pieces with mirrored bottom-half pieces:

- `1 <-> 6`
- `2 <-> 5`
- `3 <-> 8`
- `4 <-> 7`

Moving one piece should derive the paired piece's position. Joining one top-side edge should derive the mirrored bottom-side edge. If the authoritative paired position is outside the surface (`outer`), the paired piece should not render.

## Current State

Relevant files:

- `src/jigsaw/generate.ts`
- `src/jigsaw/types.ts`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/schema.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`

The persisted jigsaw state is intentionally small:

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

The board artifact stores concrete `pieces`, each with `center`, `bounds`, `mask`, and `neighbors`. Neighbor entries can include `flip`.

Current Mobius generation does not make full-image paired pieces. It creates pieces over `surfaceSize`, then sets `imageSize` to double height with `sourceImageSizeForSurface()`. For rectangular Mobius boards, `generateRectangularJigsawBoard()` adds a top/bottom seam neighbor where bottom row pieces connect to mirrored top row pieces with `flip: {x: true, y: false}`.

Current Mobius layout derives component positions by walking connected neighbors. `positionsForComponent()` tracks orientation with `orientationForPosition()`, `xorFlip()`, `applyFlipToOffset()`, and `mobiusDisplayPoint()`. Rendering then creates repeated Mobius visual copies and mirrors odd periods.

This is the part that has become fragile: geometry, logical topology, rendering, drag preview, snap checks, and outer-space flipped orientation all depend on the same implicit `flip` model.

## Proposed Model

Add explicit Mobius pairing metadata to the board artifact.

Suggested board-level shape:

```ts
type JigsawBoard = {
    imageSize: {width: number; height: number};
    surfaceSize: {width: number; height: number};
    pieceCount: number;
    grid: JigsawGrid;
    surface?: JigsawSurface;
    pieces: JigsawPiece[];
    mobiusPairs?: Record<string, number>;
};
```

For Mobius boards:

- `imageSize` remains the full source image size.
- `surfaceSize.height` is `imageSize.height / 2`.
- `pieces` contains pieces for the full source image.
- each top-half piece is paired with the mirrored bottom-half piece, and the map should be symmetric.
- each pair has one authoritative persisted position, but both paired pieces can have derived render positions while the authority is on-surface.

The pair transform should be centralized, not reimplemented in rendering, snapping, and dragging:

```ts
type MobiusPairTransform = {
    source: number;
    paired: number;
    dxSign: -1;
    dy: number;
};
```

For rectangular boards, with full-image height `H`, surface height `h = H / 2`, and width `W`:

```ts
pairedX = W - sourceX
pairedY = sourceY + h     // top -> bottom
sourceX = W - pairedX
sourceY = pairedY - h     // bottom -> top
```

The actual implementation should use piece centers and row classification rather than hardcoded numbers, because Voronoi bounds and centers are not grid-aligned.

## Position Authority

Persist concrete positions as today, but derive a paired position when needed.

Rules:

- If neither piece in a pair has a concrete persisted position, both are unplaced.
- If exactly one side has a concrete position, that side is authoritative.
- If both sides have concrete positions, choose the last-writer-wins value using the CRDT timestamp for the `positions[pieceKey]` field.
- If the authoritative position is `outer`, render only the authoritative piece and suppress the derived paired piece.
- If the authoritative position is on-surface, render both representatives from one authority through the pair transform.

Open implementation detail: `JigsawPanel` currently reads `positions` via `useValue(editor.$.positions)`, which loses per-field timestamps. LWW between two concrete paired positions may require either:

- exposing timestamps from the CRDT editor/runtime for `positions[piece]`, or
- storing an explicit position authority record in state.

The first option keeps the persisted schema smaller if the runtime can provide it cleanly.

## Connections

Preferred approach: virtual paired connections.

Keep persisting only user-created connections in `state.connections`, then expand them inside layout:

```ts
effectiveConnections = explicitConnections + derivedMobiusPairConnections
```

For every valid explicit connection `a -> b`, derive the paired connection:

```ts
pair(a) -> pair(b)
```

The direction stays the same because the directed connection encodes semantic meaning, not just geometric adjacency. In the task example, `1 -> 2` derives `6 -> 5`.

Benefits:

- avoids duplicating CRDT writes for every snap.
- avoids conflict cleanup if one replica creates the front connection while another creates the paired back connection.
- makes solved-connection counting easier to define in one derived layer.

Potential rule: if the user snaps a back-side derived edge directly, persist the canonical front-side connection instead of the back-side key. That keeps state stable and avoids storing both halves of the same Mobius fact.

## Component Layout

Introduce a Mobius-specific normalization layer before `buildPuzzleLayout()` returns renderable positions:

1. Read explicit valid connections.
2. Add virtual paired connections for Mobius boards.
3. Compute connected components over effective connections.
4. Resolve one authoritative position per pair.
5. Walk connections using ordinary offsets only; avoid orientation propagation for Mobius pairs.
6. Fill in derived paired positions with the centralized pair transform.
7. Classify `surface` versus `outer`.

This should let most rendering code treat Mobius pieces as normal pieces with concrete positions. The current special handling for `position.flip`, odd-period reflection, and `mobiusDisplayPoint()` should shrink or disappear.

## Generation Requirements

Rectangular Mobius:

- Generate pieces across the full source image.
- Pair top-half pieces with mirrored bottom-half pieces.
- Preserve ordinary intra-half neighbors.
- Add loop neighbors between top and bottom halves where the strip wraps. For the `12 / 34 / 56 / 78` example, the loop needs proper connections like `1-7` and `2-8`.
- Tabs on paired edges need to be mirrored so paired pieces physically match.

Voronoi Mobius:

- Generate sites for the top half.
- Mirror those sites into the bottom half.
- Generate pieces from the full set so paired pieces are real mirrored shapes.
- Ensure the loop/wrap edges are real neighbor relations with matching tabs.

The current Voronoi periodic Mobius code already has reflected-periodic concepts (`sharedEdgesForMobiusPolygons`, `nearbyMobiusSiteCopies`, `mobiusTransformPoint`), but it should be rechecked against the paired-piece goal: it currently derives seam neighbors among one surface's pieces, not necessarily full-image paired pieces.

## Rendering Implications

Today `JigsawPanel` has separate Mobius render paths:

- `mobiusImageTiles()`
- `mobiusPieceCopiesForRender()`
- `mobiusSurfaceForOuterPosition()`
- `drawMobiusWrappedImageRegion()`
- `position.flip`-driven mirroring for outer pieces

With paired pieces:

- on-surface rendering should render concrete pieces from full-image source coordinates.
- paired pieces should use their own source image region, not a mirrored draw of the same piece.
- outer rendering should render only the authoritative concrete piece when the pair authority is `outer`.
- drag preview should include the paired piece only when the drag is on-surface.

This means `PieceCanvas` can become simpler for Mobius: it should draw the piece's own full-image source region. Mirroring should come from the paired geometry/source, not from canvas transforms.

## Snap Behavior

Snap candidate generation should operate on effective positions and effective connections.

Expected behavior:

- Snapping `1` to `2` should create one canonical connection.
- Layout should expose the derived `6` to `5` connection.
- Snapping `6` to `5` should resolve to the same canonical connection.
- A component dragged by `1` should preview `6` at the paired transform while on-surface.
- Dropping the component outside should persist only the authoritative side and hide the paired side.

The snap-distance function probably no longer needs Mobius-period distance once surface positions are normalized into one visible surface. If the UI keeps a pannable repeated Mobius viewport, keep wrapping only in viewport/copy logic, not in piece identity or connection semantics.

## Migration / Compatibility

This is likely a schema/artifact change rather than a narrow bug fix.

Current documents may contain Mobius boards generated under the old model. Options:

- bump the jigsaw board artifact version and regenerate Mobius artifacts for new documents only.
- add artifact normalization that detects old Mobius boards without `mobiusPairs` and treats them as legacy.
- keep old documents readable but route only new Mobius boards through paired-piece layout.

Persisted state compatibility is harder because old Mobius state may include `position.flip` and connections over old piece ids. A clean path is to treat paired Mobius as a new board artifact version and not attempt full state migration unless existing documents matter.

## Testing Plan

Add focused unit tests before changing UI:

- rectangular Mobius generation creates full-image pieces and symmetric pair mapping.
- `1 <-> 6`, `2 <-> 5`, etc. mapping for a small grid.
- paired pieces have mirrored centers, mirrored masks, and matching tabs.
- loop neighbors such as `1-7` and `2-8` exist with valid reverse neighbors.
- explicit `1 -> 2` yields virtual `6 -> 5`.
- explicit back-side snap canonicalizes to the front-side key.
- moving one paired piece derives the other with flipped x and fixed y distance.
- if both paired positions exist, LWW selects authority.
- if authority is `outer`, paired piece is absent from render positions.
- drag preview includes paired positions on-surface and suppresses them outside.

Then cover the UI with one smoke/e2e test:

- create a Mobius puzzle, connect a front-side pair, verify the paired back-side connection appears, drag a paired piece outside, and verify its mate is hidden.

## Open Questions

- Should `pieceCount` in the document creation UI mean full source-image pieces, or visible surface pairs? Under the new model, a "12 piece Mobius" could mean 12 concrete full-image pieces but only 6 visible pairs on the surface.
    - visible surface pairs
- Do we need to migrate existing Mobius documents, or can paired Mobius start at a new artifact version with legacy read-only/old behavior?
    - no need
- Can the CRDT editor expose per-position timestamps for LWW pair authority, or should `JigsawState` store explicit position authority metadata?
    - the CRDT editor should expose the information it has. come up with a proposed API if `useCRDTMeta` is insufficient
- Should virtual paired connections be counted in the solved progress text, or should progress count only canonical user-created connections?
    - canonical
- For arbitrary uploaded images, should Mobius require or enforce even effective grid rows so top/bottom pairing is exact?
    - images don't define the grid count
- For Voronoi boards, should the paired bottom half be generated by mirroring top-half sites before tessellation, or by mirroring completed top-half cells and then stitching loop edges?
    - mirror before tesselation
- When a user directly drags the derived paired piece on-surface, should that immediately make it the authoritative side, or should it update the canonical paired authority transparently?
    - you choose
- Should the minimap show hidden paired pieces when authority is `outer`, or match the main viewport and suppress them?
    - match viewport. when authority is outer, the paired piece doesn't have a valid position
