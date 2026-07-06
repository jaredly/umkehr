# Plan: Mobius Paired-Piece Rearchitecture

## Decisions From Research

- `pieceCount` in the UI means visible surface pairs for Mobius puzzles. The generated Mobius board should contain `pieceCount * 2` concrete pieces.
- Existing Mobius documents do not need migration. New paired Mobius boards can be a new board artifact version or an incompatible Mobius artifact shape.
- Use CRDT metadata for paired-position LWW. If the current `useCrdtMeta` path is not enough, add the smallest API needed to expose record-entry metadata.
- Solved progress should count canonical user-created connections only, not virtual paired connections.
- Uploaded images do not define grid count; grid pairing should be controlled by generated board topology.
- Voronoi Mobius pieces should mirror sites before tessellation.
- Dragging a derived paired piece should make that concrete piece the new authoritative side on drop.
- The minimap should match the main viewport. If authority is `outer`, the paired piece has no valid position and should not appear.

## Phase 1: CRDT Metadata For Position Authority

Goal: make LWW pair authority possible without adding explicit authority fields to `JigsawState`.

Tasks:

- Confirm `editor.useCrdtMeta(editor.$.positions)` returns a `RecordMeta` whose `entries[pieceKey]` contains metadata for each persisted position.
- Add a small helper for extracting a comparable timestamp from position metadata.
  - For a `Coord` object meta, use the object's creation/replacement timestamp if available.
  - If replacement timestamps are only visible on child primitive fields, derive a stable version from the max child timestamp.
  - Keep this helper near jigsaw layout code unless it clearly belongs in `src/crdt/metadata.ts`.
- If `useCrdtMeta` cannot expose record-entry metadata cleanly, propose and implement a narrow API such as:

```ts
useCrdtRecordEntryMeta(recordNode, key): CrdtMeta | undefined
```

- Add tests around the helper/API before depending on it from `JigsawPanel`.

Checkpoint:

- Given two persisted paired positions, the app can determine which side was written later without changing `JigsawState`.

## Phase 2: Board Artifact Shape And Validation

Goal: represent paired Mobius boards explicitly.

Tasks:

- Extend `JigsawBoard` / `JigsawBoardArtifact` with Mobius pair metadata, likely:

```ts
mobiusPairs?: Record<string, number>
```

- Bump `JIGSAW_BOARD_VERSION` because new Mobius artifacts have different semantics and no migration is required.
- Update board serialization, normalization, fingerprinting, and validation to accept `mobiusPairs`.
- For non-Mobius boards, keep the field omitted.
- For Mobius boards, validate:
  - every paired key and value is a valid piece index.
  - the map is symmetric.
  - no piece pairs with itself.
  - every concrete piece is paired exactly once.
- Keep old Mobius artifacts from being silently interpreted as paired boards. Either reject them under the new version or route them through legacy behavior only if that is cheap.

Checkpoint:

- A generated Mobius board artifact clearly advertises paired-piece semantics, and old artifacts cannot accidentally enter the new layout path.

## Phase 3: Rectangular Mobius Generation

Goal: generate full-image rectangular Mobius boards with explicit top/bottom pairs.

Tasks:

- Interpret requested Mobius `pieceCount` as visible pairs and generate `pieceCount * 2` concrete pieces.
- Use a full source-image grid with twice the visible surface area.
  - The top half is the visible/front side.
  - The bottom half is the mirrored/back side.
- Build symmetric `mobiusPairs`.
  - Example `12 / 34 / 56 / 78`: `1 <-> 6`, `2 <-> 5`, `3 <-> 8`, `4 <-> 7`.
- Preserve normal intra-half neighbors.
- Add loop neighbors where the strip wraps, including cases like `1-7` and `2-8`.
- Generate tab geometry so paired pieces and loop neighbors physically fit.
- Revisit helper names that currently assume Mobius means a single surface with flipped seam neighbors.

Checkpoint:

- Rectangular Mobius generation has deterministic tests for pair mapping, centers, masks, normal neighbors, loop neighbors, reverse neighbors, and tabs.

## Phase 4: Voronoi Mobius Generation

Goal: generate real mirrored Voronoi pairs.

Tasks:

- Generate top-half Voronoi sites.
- Mirror those sites into the bottom half before tessellation.
- Tessellate the full-image site set.
- Build `mobiusPairs` from original/mirrored site identities.
- Preserve full-image neighbor relations.
- Add loop/wrap neighbor relations with valid reverse neighbors and tabs.
- Reuse current reflected-periodic helpers only where they still match the paired-piece model.

Checkpoint:

- Voronoi Mobius tests prove paired bottom pieces are mirrors of top pieces and loop edges are real neighbor relations.

## Phase 5: Effective Mobius Connections

Goal: derive paired connections virtually while preserving directed semantics.

Tasks:

- Add canonical connection helpers:
  - `pairedPiece(board, piece)`
  - `pairedConnectionKey(board, key)`
  - `canonicalMobiusConnectionKey(board, key)`
- For explicit `a -> b`, derive virtual `pair(a) -> pair(b)`.
- Ensure virtual paired connections preserve direction because direction has semantic meaning.
- Ensure snapping a derived/back-side edge persists the canonical connection key rather than duplicating both sides.
- Keep `state.connections` storing only canonical user-created connections.
- Keep solved progress counting canonical explicit connections only.

Checkpoint:

- Unit tests cover `1 -> 2` deriving `6 -> 5`, back-side snap canonicalization, duplicate prevention, and progress counting.

## Phase 6: Paired Position Resolution

Goal: compute render positions from one authoritative persisted position per pair.

Tasks:

- Add centralized Mobius pair transform helpers:
  - `mobiusPairPosition(board, sourcePiece, sourcePosition)`
  - inverse transform through the same helper by calling it with the paired source.
- Resolve authority for every pair:
  - no persisted positions: both unplaced.
  - one persisted position: that side is authoritative.
  - two persisted positions: use CRDT metadata LWW.
- If authority is on-surface:
  - render authoritative piece at its position.
  - render paired piece at the derived paired position.
- If authority is `outer`:
  - render only the authoritative piece.
  - suppress the paired piece in main viewport and minimap.
- Treat dragging a derived paired piece as making that concrete side authoritative on drop.

Checkpoint:

- Layout tests cover one-sided authority, two-sided LWW, derived paired positions, `outer` suppression, and direct drag of the derived side.

## Phase 7: Component Layout Rewrite

Goal: remove Mobius orientation propagation from connected-component layout.

Tasks:

- Split the current layout path into generic layout plus Mobius normalization.
- Build components from effective connections: explicit canonical connections plus virtual paired connections.
- Walk component positions using normal neighbor offsets.
- Remove or isolate old Mobius-specific layout concepts:
  - `position.flip`
  - `orientationForPosition`
  - `xorFlip`
  - `applyFlipToOffset` for Mobius layout
  - `mobiusDisplayPoint` as a core piece-position primitive
- Keep torus behavior unchanged.
- Preserve plane behavior unchanged.

Checkpoint:

- Existing plane and torus layout tests still pass, while Mobius tests assert paired-piece behavior instead of flipped-seam behavior.

## Phase 8: Drag, Drop, And Snap Interactions

Goal: make interaction operate on authoritative pieces plus derived paired pieces.

Tasks:

- Update drag state so a Mobius drag can include derived paired positions while on-surface.
- When dragging from a derived paired piece, set that concrete piece as the drag authority.
- On surface drop:
  - persist the authority piece position.
  - leave the counterpart's older concrete position alone if present; LWW will make it non-authoritative.
- On outer drop:
  - persist the authority piece with `outer: true`.
  - paired piece is not rendered or included in snap/minimap positions.
- Update snap candidates to use effective positions and canonical connection keys.
- Remove Mobius-period snap distance if normalized paired positions make it unnecessary. Keep viewport wrapping separate if the UI still repeats the surface visually.

Checkpoint:

- Manual interaction and unit tests show front-side and back-side snaps produce the same canonical connection, and dragging either side gives predictable authority.

## Phase 9: Rendering And Minimap

Goal: render concrete pieces from full-image source regions.

Tasks:

- Update `PieceCanvas` usage so Mobius paired pieces draw their own source image region.
- Remove mirrored drawing for paired piece source content where the geometry/source already represents the mirrored side.
- Remove `position.flip`-driven outer rendering for new Mobius boards.
- Keep any repeated viewport/tile rendering purely as a view concern.
- Update solved-image preview for Mobius so it reflects the new full-image/top-bottom pairing model.
- Update minimap positions to use the same render-position set as the main viewport, including `outer` suppression.

Checkpoint:

- Visual inspection shows paired pieces display the correct top/bottom image regions and no stale mirrored canvas transform is doing semantic work.

## Phase 10: Cleanup And Compatibility Boundaries

Goal: remove obsolete Mobius machinery without destabilizing other surfaces.

Tasks:

- Delete or quarantine old Mobius tests that assert flipped-period behavior.
- Remove unused Mobius helpers after rendering and layout no longer call them.
- Keep shared helpers only if torus or preview still needs them.
- Update `research.md` if implementation discovers a material design correction.
- Update any README/demo text if piece-count wording becomes user-visible.

Checkpoint:

- The code no longer has two competing Mobius mental models in active paths.

## Phase 11: Verification

Run targeted tests throughout, then a final full check for the example.

Unit tests:

- `src/jigsaw/index.test.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- CRDT metadata tests if a new helper/API is added.

UI/e2e:

- Add or update a jigsaw smoke test that creates a Mobius puzzle, makes a front-side connection, verifies the paired back-side connection is effective, drags the paired side outside, and verifies the paired counterpart is hidden.

Manual:

- Create rectangular Mobius puzzles with and without tabs.
- Create Voronoi Mobius puzzles with and without tabs.
- Check front/back snapping, outer drops, reshuffle, undo/redo, minimap, and solved progress.

Final commands:

```sh
npm test
cd examples/react-crdt && npm run test:e2e -- --grep jigsaw
```
