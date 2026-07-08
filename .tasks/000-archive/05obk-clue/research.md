# Research: Jigsaw Clue Button

## Goal

Add a `Clue` button to `examples/react-crdt/src/apps/jigsaw` that chooses a random puzzle neighbor connection that is not currently present and creates it, visually snapping one piece/component to another.

The intended behavior is not just adding a `connections` record. The button should also write an authority position for one side of the chosen connection so the newly connected pieces render snapped together immediately.

## Current Code Shape

Relevant files:

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- `examples/react-crdt/src/apps/jigsaw/schema.ts`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`

The CRDT jigsaw state is small:

```ts
export type JigsawState = {
    positions: Record<string, Coord>;
    connections: Record<string, number>;
};
```

Board geometry is artifact-backed. Each piece has `neighbors`, and each neighbor relation contains the offset needed to place the neighbor relative to the piece.

`JigsawPanel` already has the needed UI location:

- The header action row is `.jigsawActions`.
- Existing buttons are `Show preview`, `Reshuffle`, `Download state`, `Undo`, and `Redo`.
- `readOnly` disables direct piece dragging and undo/redo.
- `snapPulse` already highlights pieces involved in a new snap.

Manual drag snapping currently works in `finishDrag()`:

1. Build a fresh projection from `editor.latest()`.
2. Find `snapCandidates()`.
3. Filter to connections not in `latest.connections`.
4. Compute an authority piece and stored authority position.
5. Dispatch `positionPatch(...)` plus one or more `connectionPatch(...)` patches.
6. Set `snapPulse` for visual feedback.

The clue feature should reuse this data model and patch path rather than adding a new CRDT operation type.

## Useful Existing Helpers

`jigsaw.ts` already exports most primitives needed for a clue implementation:

- `buildPuzzleLayout(board, state, {positionVersions})`
- `projectJigsawBoard(board, state, options)`
- `positionsForComponent(board, component, anchor, anchorPosition, connections)`
- `positionsForSnap({board, layout, localPositions, space, persistedPositions, positionVersions})`
- `positionPatch(state, piece, position)`
- `connectionPatch(candidate)`
- `connectionKey(from, to)`
- `canonicalMobiusConnectionKey(board, from, to)`
- `placementSpaceForPosition(board, position)`
- `outerPosition(point)` and `surfacePosition(point)`
- `canonicalTorusPoint(...)`, `canonicalMobiusPoint(...)`
- `snapDistanceForBoard(...)`, `snapStrength(...)`, and `snapThreshold(...)`

`snapCandidates()` itself is not the right core primitive for the clue button because it only returns connections that are already within threshold. A clue should force a legal missing neighbor connection even if the pieces are far apart.

## Recommended Implementation Shape

Add a pure helper in `jigsaw.ts`, then call it from `JigsawPanel`.

Suggested helper shape:

```ts
export type JigsawClueResult = {
    patches: DraftPatch<JigsawState>[];
    connection: SnapCandidate;
    movedPieces: Set<number>;
    snappedPieces: Set<number>;
};

export function jigsawCluePatch({
    board,
    state,
    localPositions,
    positionVersions,
    rng = Math.random,
}: {
    board: JigsawBoardArtifact;
    state: JigsawState;
    localPositions: Map<number, Coord>;
    positionVersions?: Map<number, string>;
    rng?: () => number;
}): JigsawClueResult | null;
```

Keep the helper pure so tests can inject `rng`.

### Candidate Selection

Build candidates from board neighbor metadata, not from current distances.

For every piece and every neighbor:

1. Compute the persisted connection key.
   - Use `canonicalMobiusConnectionKey(board, from, to)` for Mobius boards.
   - Use `connectionKey(from, to)` otherwise.
2. Exclude keys already present in `state.connections`.
3. Also exclude keys already present in `layout.connections`, because Mobius boards can derive effective paired connections.
4. Exclude endpoints already in the same component. Adding an intra-component edge is a no-op visually and may create confusing depth/anchor effects.
5. Require both endpoint pieces to have a known position in the relevant snap space.

For plane boards, there is only one snap space: `plane`.

For torus and Mobius boards, consider `outer` and `surface` separately by using `positionsForSnap(...)`. This matches the manual drag path, where an action snaps either in the outside workspace or inside the surface viewport.

Recommended movement heuristic:

- Choose the random missing connection first.
- Move the smaller component to the larger component.
- If sizes tie, move the component with lower depth/less solved structure.
- If still tied, use `rng`.

This still satisfies "random connection" while avoiding the jarring case where a large solved assembly jumps to a lone loose piece.

### Creating The Snap

Once a candidate edge is chosen, treat one endpoint as the moved side and the other as the target side.

Use `positionsForComponent()` to compute the moved component's snapped position relative to the target component after adding the new connection:

```ts
const nextConnections = [...layout.connections, connection];
const snapped = positionsForComponent(
    board,
    [...movedComponent, ...targetComponent],
    targetPiece,
    targetPosition,
    nextConnections,
);
```

Then persist one authority piece from the moved component:

- Prefer the moved component's existing layout anchor if it has one.
- Otherwise use the moved endpoint piece.
- Read that authority's snapped position from `snapped`.
- Store it with `positionPatch(state, authorityPiece, storedPosition)`.

For stored position normalization:

- Plane boards: store the raw snapped position.
- Surface boards, outer clue: store `outerPosition(snappedPosition)`.
- Torus surface clue: store `surfacePosition(canonicalTorusPoint(snappedPosition, surfaceSize))`.
- Mobius surface clue: store `surfacePosition(canonicalMobiusPoint(snappedPosition, surfaceSize, mobiusOrientation))`.

Then dispatch:

```ts
[
    positionPatch(state, authorityPiece, storedPosition),
    connectionPatch(connection),
]
```

Use a `SnapCandidate`-shaped object for `connectionPatch()`. `strength` can be `1`, but matching drag behavior is slightly better:

```ts
const strength = snapStrength({
    draggedMaxDepth: maxDepth(movedPieces, layout.depths),
    draggedEndpointDepth: layout.depths.get(movedEndpoint) ?? 0,
});
```

If `maxDepth` stays private, either export a small public equivalent or use `1` for the first implementation. The clue button only creates one connection at a time, so `1` is acceptable unless tests show anchor/depth regressions.

## `JigsawPanel` Wiring

Add `Clue` to the header actions near `Reshuffle`.

Click handler:

1. Return early when `readOnly`.
2. Read `latest = editor.latest()`.
3. Call `jigsawCluePatch({board, state: latest, localPositions, positionVersions})`.
4. If result is `null`, do nothing or leave the button disabled.
5. Call `suppressLocalMoveAnimation()` only if we do not want the jumped piece to animate.
6. Dispatch `result.patches`.
7. Remove local positions for moved unplaced pieces, similar to drag-from-outer-into-surface behavior when appropriate.
8. Set `snapPulse` with `result.snappedPieces`.

Button disabled state should be:

```ts
disabled={readOnly || clueResultWouldBeNull}
```

For efficiency, compute availability with a memoized helper rather than doing heavy work in render for large boards. A single O(edges) scan is fine for 1000 pieces.

## Test Plan

Add focused tests to `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`.

Recommended unit coverage:

- Plane board with no state: clue creates one connection and one position.
- Plane board with one placed piece and one unplaced local neighbor: clue snaps the unplaced piece to the placed piece.
- Existing connection is skipped.
- Same-component missing/inferred edge is skipped or does not produce a clue, depending on final rule.
- Solved board returns `null`.
- Deterministic `rng` selects the expected candidate.
- Torus surface clue canonicalizes stored surface positions but still lays out the connected pieces adjacent across a seam.
- Torus/Mobius outer clue stores `outer: true`.
- Mobius clue uses canonical keys and does not duplicate an effective paired connection.

UI coverage can stay light unless there is already a Playwright path for this app. A Vitest/React test that clicks `Clue` and observes a new connection count would be enough if the existing test setup supports it.

## Open Questions

- Should "random connection" mean any missing logical neighbor edge, or only a missing edge involving at least one currently visible/unplaced piece? Recommended: any legal missing edge whose endpoints have positions or local staged positions.
    - sounds good
- When both endpoint components are already placed, is it acceptable for one component to jump? Recommended: yes, but always move the smaller component.
    - the jump will happen by resolving which place was done more recently as authoritative. no extra work needed
- On torus/Mobius boards, should clues prefer the surface when both endpoints are on the surface and otherwise prefer outer? Recommended: yes.
    - yes
- Should a clue consume only one connection, or should it add all simultaneously aligned candidates like manual drag can? The task says a random connection, singular, so add one.
    - one is fine
- Should the button be hidden or disabled when the puzzle is solved? Recommended: disabled, because the join counter already tells the user why it has no work.
    - disabled
- Should clue actions be undoable? Recommended: yes, by dispatching normal patches through the editor history.
    - as normal
- Should clue selection be shared/deterministic across peers? Recommended: no. The local actor chooses randomly and broadcasts the resulting CRDT patches.
    - no

## Likely Files To Change

- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
  - Add `jigsawCluePatch(...)` and supporting candidate helpers.
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
  - Import helper, add `Clue` button, dispatch patches, trigger pulse.
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
  - Add pure helper tests for plane, surface, existing-connection, and solved states.

