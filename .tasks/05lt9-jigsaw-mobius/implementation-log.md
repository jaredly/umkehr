# Implementation Log

## 2026-07-01

- Started Phase 1: core surface typing and visible surface sizing.
- Added `mobius` to the core surface union, added `surfaceSize` to generated boards, and updated artifact normalization to preserve Mobius boards while defaulting legacy boards to `surfaceSize = imageSize`.
- Added optional neighbor `flip` typing ahead of Phase 2.
- Verification: `pnpm --dir examples/react-crdt exec vitest run src/apps/jigsaw/jigsaw.test.ts` passed.
- Verification: `npx vitest run src/jigsaw/index.test.ts` passed.
- Issue: the originally planned `pnpm --dir examples/react-crdt exec vitest run ../../src/jigsaw/index.test.ts` does not match files because the React example Vitest config is rooted under `examples/react-crdt`; use root `npx vitest run src/jigsaw/index.test.ts` for core jigsaw tests.
- Started Phase 2: added exported `JigsawNeighbor` / `JigsawNeighborFlip` types, carried optional flip metadata through shared-edge neighbor generation, and normalized artifact neighbor flips on load.
- Verification after Phase 2 metadata plumbing: React jigsaw unit tests and root jigsaw unit tests passed.
- Started Phase 3: added rectangular Mobius top/bottom seam generation. The seam connects bottom column `col` to top column `cols - 1 - col`, carries `flip: {x: true, y: false}`, and computes offsets from a reflected top-piece copy shifted by one visible surface height.
- Added core tests for rectangular Mobius source size vs surface size, no x seam neighbors, reflected y seam neighbors, and tabbed seam generation sanity.
- Verification after Phase 3 rectangular work: `npx vitest run src/jigsaw/index.test.ts` and `pnpm --dir examples/react-crdt exec vitest run src/apps/jigsaw/jigsaw.test.ts` passed.
- Started Phase 4: added Voronoi Mobius seam discovery using vertically shifted, horizontally reflected polygon copies for nonzero y periods.
- Issue: a quotient-style Voronoi cell construction let reflected period copies "win" visible-domain area, which would require disconnected/transformed regions per piece. The current artifact model supports one polygon/mask per piece, so this caused visible coverage loss.
- Workaround: keep Voronoi piece shapes as visible-domain Voronoi cells, and use reflected copies only to discover Mobius seam neighbors/tab edges. This preserves full visible coverage and still gives seam neighbors `flip: {x: true, y: false}`.
- Verification after Phase 4 Voronoi work: `npx vitest run src/jigsaw/index.test.ts` and `pnpm --dir examples/react-crdt exec vitest run src/apps/jigsaw/jigsaw.test.ts` passed.
- Started Phase 5: added Mobius surface-size, display-point, canonical/nearest-equivalent, logical-drop, and snap-distance helpers.
- Note: no separate transform-aware component layout structure was needed for the first pass because Mobius seam neighbor offsets are generated in the reflected cover. Snap comparison does need `mobiusDistance()` so canonical top-side pieces can match their reflected odd-period equivalents.
- Verification after Phase 5 helper work: React jigsaw unit tests and root jigsaw unit tests passed.
- Started Phase 6: made Mobius image artifacts feed half-height visible geometry into board generation while preserving the full 2x source image size; stock Mobius boards now get full source `imageSize` from core generation.
- Updated upload processing so Mobius processed image heights are even, cropping by one pixel after scaling when necessary.
- Added React jigsaw tests for Mobius document validation, stock source/visible sizes, and a 200x400 uploaded source producing a 200x200 visible surface.
- Verification after Phase 6 image/artifact work: React jigsaw unit tests and root jigsaw unit tests passed.
- Started Phase 7: generalized the React surface rendering path so Mobius uses the visible `surfaceSize`, ignores x surface panning, maps pointers through Mobius odd-period reflection, and uses `mobiusDistance()` for seam snap comparisons.
- Added canvas band/mirror support so Mobius pieces and preview images can render front/back source halves with horizontal mirroring on odd periods.
- Updated minimap cut rendering so Mobius omits the torus x-cut line and uses visible surface sizing for colors/bounds.
- Verification after Phase 7 UI wiring: React jigsaw unit tests and root jigsaw unit tests passed.
- Bug: initial Mobius render-copy helper canonicalized every vertical period back into the viewport, so front and reflected back copies could overlap even when a piece had not crossed the top/bottom edge.
- Fix: Mobius rendering now computes one raw vertical cover coordinate, reduces it to the current visible period, and renders only adjacent tile copies at `localY + tile * surfaceHeight`. The individual tile parity controls mirroring, so only the copy that wraps across an edge flips.
- Added a Playwright regression assertion that a newly placed Mobius piece has exactly one visible surface copy before crossing a boundary.
- Verification after render-copy fix: React jigsaw unit tests, root jigsaw unit tests, React example typecheck, and focused Mobius Playwright smoke test passed.
- Final verification: full `pnpm --dir examples/react-crdt exec playwright test tests/smoke/jigsaw-solo.spec.ts` passed after fixing the document-manager helper race.
- Bug: connected Mobius components that crossed the top/bottom seam flipped visually, but subsequent neighbor offsets were still applied in the unflipped basis. This made multi-piece connected components render disconnected or connected in the wrong direction after crossing the seam.
- Fix: component layout now propagates an orientation flag through connected pieces. Mobius anchor orientation is derived from the anchor's y-period parity, seam neighbors XOR in their `flip`, and offsets are flipped before being applied when the current piece is on the back side. Snap candidate expectation uses the same orientation-aware offset transform.
- Added regressions for a Mobius component crossing the seam and extending sideways, for a back-side anchor, and for snapping back-side horizontal neighbors.
- Verification after orientation fix: React jigsaw unit tests, root jigsaw unit tests, React example typecheck, and focused Mobius Playwright smoke test passed.
