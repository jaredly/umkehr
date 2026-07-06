# Plan: Mobius Shuffle Starts

## Goal

For Mobius jigsaw puzzles, initial local placement and reshuffle should independently choose, per unplaced Mobius pair, whether the visible unplaced piece is the canonical representative or its mirror pair. The choice is purely local, like existing shuffle positions, and should be approximately 50/50 by using a per-piece random check.

No persisted CRDT schema, board artifact format, or user-visible controls should change.

## Phase 1: Add Local Mobius Staging Helpers

Add helper functions near the existing jigsaw placement/projection utilities, preferably in `jigsaw.ts` so they can be unit tested from `jigsaw.test.ts`.

Suggested helpers:

- `unplacedPieceIsAvailable(board, layout, piece)`: returns true when a local unplaced piece id should be treated as visible/unplaced. For non-Mobius boards this can be equivalent to the current representative check. For Mobius boards, either side of an unplaced pair should be accepted as long as neither side is placed by `layout.positions`.
- `localUnplacedDisplayPieces(board, representatives, seed)`: returns the concrete piece ids to stage locally.

Behavior:

- Non-Mobius boards return the input `representatives` unchanged.
- Mobius boards keep exactly one concrete piece per unplaced pair.
- For each representative, get `pairedPiece(board, representative)`.
- If there is no pair, keep the representative.
- Otherwise use a seeded pseudo-random value for that representative and seed; when it is `< 0.5`, return the paired piece, otherwise return the representative.

Use the existing seeded packing style rather than adding global randomness. If `seededPieceRank` remains private, either expose a small local helper or add a new deterministic random helper for this case.

## Phase 2: Update Local Layout Creation And Maintenance

Update `JigsawPanel.tsx` so `LocalLayoutState.positions` stores the concrete displayed piece ids, not always the canonical representatives.

Touch points:

- Initial state around `initialLocalLayoutSeed`.
- The local-layout maintenance `useEffect`.
- The `Reshuffle` button.
- `arrangeLocalUnplacedPieces`.

Implementation shape:

1. Keep `unplaced = unplacedPieces(board, layout)` as the canonical representative list.
2. In `arrangeLocalUnplacedPieces`, first convert representatives into display pieces with `localUnplacedDisplayPieces(board, pieces, seed)`.
3. Pass those display pieces to `arrangeUnplacedPieces`.
4. On reshuffle, rebuild all local unplaced positions with the new seed. This intentionally re-rolls which side is displayed.
5. In the maintenance effect, preserve existing local positions if the currently displayed piece is still eligible. If a representative is missing entirely, generate from the current seed and add whichever display side the helper chooses.

Given the "whatever is simpler" answer for newly available pairs, it is acceptable for newly available pairs to be derived from the current local seed rather than remembering old side choices.

## Phase 3: Update Projection And Minimap Semantics

Update `projectJigsawBoard` in `jigsaw.ts` so paired-side local pieces are treated as real unplaced pieces.

Current issue:

- `projectJigsawBoard` builds `unplacedSet` from canonical representatives.
- Local positions whose key is the paired side currently land in `render.all` but not `render.unplaced`.

Needed behavior:

- For non-Mobius boards, keep existing behavior.
- For Mobius boards, when iterating `localPositions`, include a piece in `render.unplaced` if `unplacedPieceIsAvailable(board, layout, piece)` is true and it is not active.
- Because `projection.minimap` currently reads `render.unplaced` first for surface boards, this will make the minimap match the piece side the user sees.
- Ensure only the staged side is rendered. Do not also synthesize or render its representative mate in the unplaced tray.

Keep placed/surface Mobius pair derivation unchanged. This change is only for local unplaced pieces.

## Phase 4: Tests

Add focused unit tests in `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`.

Recommended tests:

1. `localUnplacedDisplayPieces` returns the original list unchanged for non-Mobius boards.
2. For a Mobius board, it returns exactly one piece per unplaced pair and never both sides of the same pair.
3. For a seeded 12-piece Mobius board, at least one display piece is a paired side and at least one remains a representative side. Do not assert exact half since the accepted behavior is `random() < 0.5` per pair.
4. Different seeds can produce different display-side choices.
5. `projectJigsawBoard` renders a paired-side local position in `render.unplaced`.
6. `projectJigsawBoard` minimap contains that same paired-side piece, so it matches the visible tray.
7. If either side of a Mobius pair is placed outer/surface, the paired side is not eligible for local unplaced rendering.
8. Existing non-Mobius unplaced projection behavior is unchanged.

Existing Mobius drag/drop and snap tests should continue to pass unchanged.

## Phase 5: Verification

Run the focused test file:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
```

If this app has broad type or lint checks available and quick enough, run the relevant project check as well.

Manual smoke test if desired:

1. Start the React CRDT dev server.
2. Create a Mobius jigsaw.
3. Confirm initial unplaced pieces include a mix of top-side and mirror-side pieces.
4. Click `Reshuffle` several times and confirm both positions and visible pair sides change.
5. Drag a mirror-side unplaced piece and confirm snapping/drop behavior still works.

## Non-Goals

- Do not store flip choices in the CRDT document.
- Do not add UI labels or markers for flipped pieces.
- Do not change board generation or `mobiusPairs`.
- Do not alter placed Mobius pair derivation, canonical snap keys, or existing connection behavior.
