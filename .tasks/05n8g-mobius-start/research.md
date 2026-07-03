# Research: Mobius Shuffle Starts

## Task

`examples/react-crdt/src/apps/jigsaw`: shuffling pieces for a Mobius puzzle should randomly "flip" about half of the unplaced pieces by showing the mirror-pair piece instead of always showing the canonical representative. Initial local placement should do the same.

## Current Behavior

Mobius boards already model each visible puzzle piece as a pair:

- `JigsawBoardArtifact.surface === 'mobius'`
- `board.mobiusPairs` maps each piece to its mirror mate.
- `pairedPiece(board, piece)` reads that mapping.
- `mobiusPairPosition(board, sourcePiece, sourcePosition)` derives the paired position by reflecting across board width and applying the pair's center-y delta.

For unplaced pieces, the app intentionally stages only one side of each pair:

```ts
export function unplacedPieces(board: JigsawBoardArtifact, layout: PuzzleLayout) {
    if (isPairedMobiusBoard(board)) return unplacedMobiusPairRepresentatives(board, layout);
    // ...
}
```

`unplacedMobiusPairRepresentatives` chooses a stable representative for each fully unplaced pair. It prefers the piece whose center is in the earlier/top band, then the lower piece id as a tie-break. This means the unplaced tray always shows the same side of every Mobius pair.

The panel uses those representatives here:

- Initial local layout: `JigsawPanel.tsx` around `initialLocalLayoutSeed`.
- Missing/unplaced update: `setLocalLayout` effect.
- Reshuffle: the `Reshuffle` button increments `seed` and calls `arrangeLocalUnplacedPieces`.

`arrangeLocalUnplacedPieces` currently delegates directly to `arrangeUnplacedPieces(board, pieces, surfaceSize, seed)` and copies those same piece ids into `localLayout.positions`.

## Important Constraint

The core persisted CRDT state should not need to change for this task.

The "flip" requested here is a local staging/render choice for unplaced pieces. Once the player drags a shown mirror-side piece, existing Mobius drag/drop behavior already knows how to persist that actual piece id and derive its pair on the surface:

- `projectJigsawDrag` adds paired drag positions only for surface drags.
- Outer drags do not add hidden paired pieces.
- `dropAuthorityPiece` already chooses the mirrored authority if a mirrored snap wins.
- `canonicalMobiusConnectionKey` canonicalizes paired-side snap keys.

So the likely fix belongs in local unplaced staging plus projection, not in the document schema.

## Current Gap

It is not enough to make `arrangeLocalUnplacedPieces` sometimes return the paired piece id.

`projectJigsawBoard` currently computes:

```ts
const unplacedSet = new Set(unplacedPieces(board, layout));
```

Then it only renders local positions in the unplaced layer when the local piece id is in that set:

```ts
if (unplacedSet.has(piece) && !activePieces.has(piece)) {
    unplaced.set(piece, projectedPiece(...));
}
```

For Mobius boards, `unplacedSet` contains only representatives. If local layout starts returning a paired-side id such as `15` instead of representative `0`, that paired piece would be added to `render.all` but not to `render.unplaced`, so it would not appear in the outer unplaced tray and would not be included in unplaced snap positions.

The `setLocalLayout` effect also assumes `unplaced` contains the exact local piece keys. It preserves `current.positions.get(piece)` only for each representative and deletes all other keys. If a previous shuffle chose the paired side, the next unplaced-layout maintenance pass would likely drop it and regenerate the representative side.

## Likely Implementation Path

Keep `unplacedPieces(board, layout)` as a stable list of pair representatives. Add a small helper layer for local staging:

1. For each Mobius unplaced representative, choose either the representative or its paired piece based on the local layout seed.
2. Arrange the chosen display pieces, not the representative list, so asymmetric Voronoi/tabbed bounds are packed using the piece that will actually render.
3. In `projectJigsawBoard`, treat either side of an unplaced Mobius pair as eligible for `render.unplaced` and snap maps when neither side is placed.
4. In the local-layout maintenance effect, preserve an existing local position if either the representative or its paired side is already staged.
5. On reshuffle, intentionally re-roll the side choices by incrementing the seed and rebuilding all local unplaced positions.

A concrete helper shape:

```ts
function localUnplacedDisplayPieces(board, representatives, seed): number[] {
    // non-Mobius: return representatives
    // Mobius: for each representative, choose representative or pairedPiece(board, representative)
}
```

For "about half", seeded parity is probably sufficient:

```ts
seededPieceRank(representative, seed) % 2 === 0
```

If exact half is preferred, sort representatives by seeded rank and flip the first `Math.floor(representatives.length / 2)`. That gives more predictable counts for small puzzles.

## Tests To Add

Focused tests should cover the behavior without requiring a full browser test:

1. A Mobius staging helper returns exactly one piece per unplaced pair.
2. Different seeds can choose different sides.
3. About half, or exactly half if that is chosen, are paired-side ids for a 12-piece Mobius puzzle.
4. `projectJigsawBoard` renders a paired-side local position as `render.unplaced` when its representative pair is unplaced.
5. The representative side is not also rendered when the paired side is staged.
6. Existing placed/outer behavior is unchanged: if either side of a pair is placed, neither side appears in unplaced staging.

Existing related tests already cover:

- One unplaced representative per Mobius pair.
- Paired surface positions.
- Mirrored drag authority.
- Paired-side snap canonicalization.
- Suppressed paired mates for outer placements.

## Open Questions

1. Should "half" be exact for every shuffle, or is deterministic seeded parity acceptable as "about half"?
    - if (random() < 0.5) for each piece is fine
2. When an unplaced pair becomes newly available because of undo/remote changes, should its shown side be derived from the current shuffle seed, or should it preserve the last side seen locally if known?
    - whatever is simpler
3. Should the flip choice be purely local per editor, meaning two collaborators may see different unplaced sides, or should it be encoded in shared state/artifacts so everyone sees the same tray?
    - purely local, just like shuffle positions
4. Should there be any visual indication that an unplaced piece is showing the mirror side, or is the piece image/shape enough?
    - nope
5. Should the minimap show only the staged side for unplaced pieces, matching the tray, or should it continue to reason in canonical representatives?
    - it should match what the user sees
