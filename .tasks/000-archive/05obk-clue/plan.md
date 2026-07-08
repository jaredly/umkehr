# Plan: Jigsaw Clue Button

## Decisions From Research

- A clue chooses any legal missing neighbor connection whose endpoints have persisted positions or local staged positions.
- Add one connection per click.
- Disable the button when there are no clueable missing connections.
- Dispatch normal editor patches so clue actions participate in undo/redo as usual.
- Selection is local and random; peers receive only the resulting CRDT patches.
- For torus/Mobius boards, prefer a surface clue when both endpoints are on the surface; otherwise use outer placement.
- When both endpoint components already have persisted positions, do not invent a separate movement heuristic. Add the connection and let the existing layout authority logic choose the most recent persisted position as the component anchor.

## Phase 1: Pure Clue Planning Helper

Add a pure helper in `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`.

Suggested public API:

```ts
export type JigsawClueResult = {
    patches: DraftPatch<JigsawState>[];
    connection: SnapCandidate;
    movedPieces: Set<number>;
    snappedPieces: Set<number>;
};

export function jigsawCluePatch(input: {
    board: JigsawBoardArtifact;
    state: JigsawState;
    localPositions: Map<number, Coord>;
    positionVersions?: Map<number, string>;
    rng?: () => number;
}): JigsawClueResult | null;
```

Implementation steps:

1. Build `layout = buildPuzzleLayout(board, state, {positionVersions})`.
2. Build an `existingKeys` set from both `state.connections` and `layout.connections`.
3. Build snap-position maps:
   - Plane: one `plane` map.
   - Torus/Mobius: `surface` and `outer` maps via `positionsForSnap(...)`.
4. Walk `board.pieces[*].neighbors` and collect missing legal candidates:
   - Use canonical Mobius keys.
   - Skip already-existing/effective keys.
   - Skip endpoints in the same component.
   - Require both endpoints to exist in the chosen snap-position map.
   - Prefer `surface` over `outer` for surface boards when both are possible.
5. Pick one candidate with `rng`.
6. Return `null` when there are no candidates.

Connection strength can start at `1`. If anchor/depth tests expose a problem, add/export a small helper for the same `snapStrength(...)` calculation used by drag snapping.

## Phase 2: Patch Construction Rules

For the selected clue candidate, generate patches according to endpoint placement state.

Case A: both endpoint components already have persisted positions.

- Dispatch only `connectionPatch(candidate)`.
- Let `buildPuzzleLayout()` choose the joined component's anchor from existing persisted position versions.
- `movedPieces` can be the component that will visually move after recomputing with the chosen anchor, if easy to calculate; otherwise include both endpoints for pulse only.

Case B: one endpoint/component is only locally staged.

- Persist the staged side so the connection produces visible placement.
- Use the persisted endpoint as the target.
- Use `positionsForComponent()` with `nextConnections = [...layout.connections, candidate]`.
- Persist one authority piece from the staged component:
  - Prefer the component anchor when one exists.
  - Otherwise use the staged endpoint.
- Normalize stored position:
  - Plane: raw position.
  - Outer: `outerPosition(...)`.
  - Torus surface: `surfacePosition(canonicalTorusPoint(...))`.
  - Mobius surface: `surfacePosition(canonicalMobiusPoint(...))`.
- Dispatch `[positionPatch(...), connectionPatch(candidate)]`.

Case C: both endpoints are only locally staged.

- Choose one side as the authority target using the selected candidate orientation and `rng` for tie-breaking.
- Persist one authority position for the other side with the same `positionsForComponent()` flow.
- Dispatch `[positionPatch(...), connectionPatch(candidate)]`.

Return `snappedPieces` as `{candidate.from, candidate.to}` plus any moved component pieces that are easy to identify. This feeds the existing pulse UI.

## Phase 3: Wire The Button

Update `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`.

1. Import `jigsawCluePatch`.
2. Compute clue availability with `useMemo`, using `board`, `editor.latest()` state inputs available in render, `localPositions`, and `positionVersions`.
3. Add a `Clue` button near `Reshuffle`.
4. Disable it when `readOnly` or no clue is available.
5. On click:
   - Recompute with `editor.latest()` so the action uses current CRDT state.
   - If no result, return.
   - Dispatch `result.patches`.
   - Remove local staged positions for any pieces that were persisted/placed by the clue.
   - Set `snapPulse` from `result.snappedPieces`.

Do not special-case undo/redo. Normal editor dispatch should make clue actions undoable.

## Phase 4: Tests

Add tests in `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`.

Core helper tests:

- Empty plane board with local staged pieces returns a connection and position patch.
- Plane board with one persisted piece and one local neighbor persists the local side and connects.
- Plane board with two persisted components returns only a connection patch and relies on existing anchor/version behavior.
- Existing connections are skipped.
- Endpoints in the same component are skipped.
- Solved board returns `null`.
- Injected `rng` chooses a predictable candidate.
- Torus board prefers surface when both endpoints are surface-available.
- Torus outer clue stores `outer: true`.
- Mobius board uses canonical connection keys and skips effective paired duplicates.

UI test, if existing test infrastructure supports it:

- Render `JigsawPanel`, click `Clue`, and verify the join count increments and the button disables once solved.

## Phase 5: Verification

Run the focused test suite:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
```

If UI code changes are non-trivial, also run the app locally and manually check:

- Clue appears in the header and is disabled in read-only/solved states.
- Clicking clue visibly snaps pieces/components.
- Undo reverts the clue.
- Reshuffle still only affects unplaced local layout.
- Torus/Mobius boards still prefer surface clues when appropriate.

