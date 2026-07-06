# Implementation Log: Mobius Shuffle Starts

## Phase 1: Local Mobius Staging Helpers

- Added exported `unplacedPieceIsAvailable` and `localUnplacedDisplayPieces` helpers in `jigsaw.ts`.
- Added deterministic seeded 50/50 selection using the existing integer hash style.
- Updated `projectJigsawBoard` to allow paired-side local unplaced pieces into the unplaced render/snap path.
- No issues encountered in this phase.

## Phase 2: Local Layout Wiring

- Updated `JigsawPanel.tsx` so initial placement and reshuffle arrange the concrete displayed side returned by `localUnplacedDisplayPieces`.
- Updated local-layout maintenance to preserve either representative-side or paired-side local positions for still-unplaced Mobius pairs.
- Workaround: newly available pairs are regenerated from the current local seed instead of remembering older side choices, matching the answered open question that the simpler behavior is acceptable.
- Issue encountered: `examples/react-crdt` typecheck caught a strict-null narrowing error when writing a staged piece id after a ternary. Fixed by using explicit `stagedPiece !== null` blocks.

## Phase 3: Tests

- Added focused unit tests for local Mobius display-side selection, seed variation, paired-side unplaced projection, minimap matching, and placed-pair ineligibility.
- Confirmed existing Mobius drag/drop and snap tests remain unchanged.

## Phase 4: Verification

- `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`: passed, 115 tests.
- `npm run typecheck`: passed.
- `npm exec tsc -- -p examples/react-crdt/tsconfig.json --noEmit`: passed.
