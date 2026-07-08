# Implementation Log: Jigsaw Clue Button

## Phase 0: Setup

- Started from `.tasks/05obk-clue/plan.md` and the inline decisions in `research.md`.
- Noted the worktree already has unrelated uncommitted jigsaw changes. I will keep edits scoped to the clue task and avoid reverting existing changes.

## Phase 1/2: Pure Helper And Patch Construction

- Added `jigsawCluePatch(...)` in `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`.
- The helper collects missing neighbor connections from board metadata, skips existing/effective connections, skips same-component endpoints, and returns normal `positionPatch(...)` / `connectionPatch(...)` patches.
- For torus/Mobius boards, the helper prefers surface clues only when both components have persisted surface positions. If only staged local pieces are available, it uses outer placement; if a surface-placed target cannot be represented in outer space, it falls back to a surface clue.
- Connection strength currently starts at `1`, as planned. No workaround needed yet.

## Phase 3: UI Wiring

- Added a `Clue` button to `JigsawPanel` near `Reshuffle`.
- The button is disabled for read-only panels and when `jigsawCluePatch(...)` returns `null`.
- On click, the panel recomputes against `editor.latest()`, dispatches the returned patches, removes local staged positions for pieces that became placed, and triggers the existing snap pulse.

## Phase 4: Tests

- Added focused `jigsawCluePatch(...)` tests covering local staged plane clues, persisted-component clues, same-component/existing skips, fully connected boards, local-only torus outer storage, and Mobius canonical keys.
- Issue encountered: the first Mobius local candidate may be selected in the reciprocal orientation, producing canonical key `1:0` rather than `0:1`. This is valid because Mobius canonicalization is paired-orientation based, not undirected. Adjusted the test to assert the result matches `canonicalMobiusConnectionKey(...)` for the selected orientation.

## Phase 5: Verification

- Ran `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`.
- Result: 1 test file passed, 126 tests passed.
- Ran `git diff --check`.
- Result: no whitespace errors.
