# Research: Mobius Border Piece Flip While Panning

## Task

`examples/react-crdt/src/apps/jigsaw`: on a Mobius board, pieces on the top or bottom border can render flipped when their center point passes out of the visible board. Panning vertically makes those pieces flip back and forth.

## Relevant Code

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
  - Renders Mobius surface pieces by calling `mobiusPieceCopiesForRender` with `torusViewport.panY`.
  - Passes each returned copy to `renderPiece`.
  - Uses `mirrorX: copy.back` for the piece canvas.
  - Renders preview image bands separately via `mobiusImageTiles`, which uses half-height periods.
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
  - `mobiusPieceCopiesForRender` computes visible Mobius piece copies.
  - `mobiusPeriodBack(period)` treats odd half-height periods as the back side.
  - `canonicalMobiusPoint` keeps x clamped and y modulo `surfaceSize.height * 2`.
  - `mobiusPairPosition` derives the paired piece position by mirroring x and offsetting y by the pair centers.
- `src/jigsaw/generate.ts`
  - Mobius boards use a two-surface-height source image.
  - `surfaceSize.height` is the visible board height and `imageSize.height` is `surfaceSize.height * 2`.

## Key Clarification

The Mobius board is now in a fully reified mode: each front-side piece has a corresponding backside piece. Because of that, individual pieces should never be visually flipped at render time. If the user is looking at the back side of the Mobius surface, the renderer should show the corresponding backside piece, not draw the front-side piece with `mirrorX`.

This changes the diagnosis. The bug is not only that the flip decision is unstable near the top/bottom border. The larger issue is that `JigsawPanel` still has a render path that mirrors piece canvases:

```ts
mirrorX: copy.back
```

That path belongs to the older implicit-backside model and conflicts with the reified-piece model.

## Current Behavior

The panel renders Mobius pieces inside a clipped viewport of height `surfaceSize.height`.

For a placed surface piece:

1. `JigsawPanel` gets the logical surface position from `renderedSurfacePlacedPositions`.
2. `mobiusPieceCopiesForRender` combines the logical position with `panY`.
3. It computes `rawY = position.y + panY`.
4. It reduces that to `localY` modulo `surfaceSize.height * 2`.
5. It tries three copies at `localY + cycle * fullHeight`.
6. For each overlapping copy, it sets `back` from `period = floor((rawY + cycleOffset) / surfaceSize.height)`.
7. `JigsawPanel` renders the same piece with `mirrorX = copy.back`.

This means the visible copy's mirror state is tied to the half-height period containing the piece center after pan. A border piece can still overlap the visible viewport after its center has moved just outside `0..surfaceSize.height`. When that happens, the visible sliver can switch to the adjacent half-height period, causing `back` to toggle even though the piece is visually crossing the edge continuously.

That matches the report: top/bottom-border pieces flip when the center point leaves the visible board, and vertical panning makes the same piece cross that threshold repeatedly.

In the current model, that visual flip should not happen at all. Crossing between front/back Mobius periods should select between reified paired pieces, not mirror the same canvas.

## Why This Looks Suspicious

The Mobius preview image tiling is period-based over `surfaceSize.height`:

```ts
const basePeriod = Math.floor(pan.panY / surfaceSize.height);
const localY = pan.panY - basePeriod * surfaceSize.height;
```

Piece copies use a two-height cycle for placement:

```ts
const fullHeight = surfaceSize.height * 2;
const rawY = position.y + panY;
const baseCycle = Math.floor(rawY / fullHeight);
const localY = rawY - baseCycle * fullHeight;
```

The copy position uses the two-height `localY`, but the flip uses a half-height `period`. That can be correct for representing a full Mobius loop, but it creates a boundary-sensitive render decision: the copied element is clipped against the single visible surface, while the flip is decided from the half-height band containing the center.

The current tests cover the helper, but they do not cover pan stability at the viewport border:

- `uses the half-height mobius display period when a vertical pan wraps upward`
- `reports back-side mobius copies as the odd half-height period`

Those tests assert specific period behavior for simple cases. They do not assert that a piece overlapping the top or bottom edge keeps a visually stable orientation as pan moves by a few pixels around the edge.

## Likely Root Cause

`mobiusPieceCopiesForRender` exposes `back`, and `JigsawPanel` consumes it as a visual flip for piece canvases. That is stale behavior from the implicit backside model.

The center-derived period is still fragile for border pieces because a jigsaw piece has height. Its rect can overlap the visible board while the center is above or below the clipped area. For those frames, the helper can render a copy from the neighboring period with `back` toggled.

But under the reified backside-piece model, the immediate correctness issue is simpler: a piece render copy should not use `mirrorX` based on `copy.back`.

There is a second closely related risk: `copyPrimary` is `cycle === 0`. Near a boundary, the visible copy may be `cycle === -1` or `cycle === 1`, so refs and pointer targeting can shift to a non-primary copy. The task describes visual flipping, but any fix should verify drag/pointer behavior at the same edges.

## Suggested Fix Direction

Remove visual piece flipping from the Mobius render path.

Candidate approach:

1. Stop passing `mirrorX: copy.back` for rendered Mobius pieces.
2. Decide whether `mobiusPieceCopiesForRender` should still return `back` for non-piece uses, or whether it should return a display-period/side value that callers use to select the appropriate reified piece.
3. When a visible period is a backside period, render the paired backside piece instead of mirroring the current piece.
4. Keep preview-image mirroring separate. `SolvedImageCanvas` may still need Mobius image reflection because it is drawing the source image, not a reified piece.
5. Choose `primary` by the copy actually nearest the current visible board, not necessarily `cycle === 0`.

A narrow patch might simply remove `mirrorX: copy.back` from the piece render call. That should stop the visible flipping, but it may reveal whether the renderer is showing the wrong reified piece in back-side periods. The more complete fix is to make the copy helper and renderer explicitly select the logical displayed piece for the current Mobius side.

## Suggested Tests

Add unit tests around `mobiusPieceCopiesForRender` before changing UI rendering.

Important cases:

- A top-edge piece whose rect overlaps the visible viewport while its center is just above `0`.
- A bottom-edge piece whose rect overlaps the visible viewport while its center is just below `surfaceSize.height`.
- The same piece and pan values on both sides of the center-crossing threshold should not flip if the visible overlap is continuous.
- A piece in the true back half should render as its reified backside piece, not as a mirrored front-side piece.
- A panned front-half piece wrapping by a full Mobius cycle should still render with `back: false`.
- No rendered `.jigsawPiece` should receive `data-piece-flip-x="true"` on Mobius boards.

The current snapshot `.tasks/05n6p-border-flip/mobius-borders.json` looks useful as a repro fixture. It is a 12-piece tabbed Voronoi Mobius board with:

- `imageSize: {width: 720, height: 1080}`
- `surfaceSize: {width: 720, height: 540}`
- `pieceCount: 24`

That means the visible top/bottom boundary is exactly the half-height period boundary where `back` toggles.

## Verification So Far

Ran:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
```

Result: pass, 112 tests.

This confirms the existing jigsaw tests do not currently catch the bug.

## Open Questions

- Should a border piece be allowed to render as one continuous clipped copy across the top/bottom edge, or should it split into front/back fragments when it straddles a Mobius half-period boundary?
- When a piece straddles a Mobius half-period boundary, should the renderer split it into front/back reified pieces, or choose one side until the piece fully crosses?
- Should `mobiusPieceCopiesForRender` support multiple visible copies for one piece at top/bottom edges, or should it select exactly one copy to avoid duplicate pointer targets?
- Should `copyPrimary` be based on visible overlap/nearest copy rather than `cycle === 0`?
- Should dragged Mobius pieces use the same render-copy logic as resting pieces, or should dragging intentionally preserve the orientation from drag start until drop?
- Is `.tasks/05n6p-border-flip/mobius-borders.json` intended to become a committed regression fixture, or is it only a local repro snapshot?
