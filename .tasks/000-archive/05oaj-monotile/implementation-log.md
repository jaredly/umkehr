# Implementation Log: Hat Aperiodic Monotile Jigsaw Type

## Phase 1: Public Type And App Integration

- Started by wiring the public `hat` generation type through core and app-level type surfaces.
- Planned `backgroundColor` as an optional concrete board/artifact field so loaded hat artifacts can render outside-image regions without remembering their creation type.
- Added `hat` to `JigsawGenerationType`, app validation, create-dialog options, and SVG CLI help/title text.
- Added plane-only validation in the app and a core-generation error path for non-plane hat boards.
- Added optional `backgroundColor` preservation in app artifact normalization.

Issues/workarounds:

- The core dispatch temporarily referenced missing helpers during phase staging; Phase 2/3 filled those in.

## Phase 2: Hat Geometry Module

- Added `src/jigsaw/hat.ts`, porting the author-reference hat outline, affine helpers, H/T/P/F metatiles, and substitution patch construction.
- Implemented seeded random crop/rotation/reflection and broad count tuning inside `buildHatPatch()`.
- Direct smoke check: `generateJigsawBoard(30, {type: 'hat', seed: 'hat'})` produced 40 full tiles with black background metadata.

Issues/workarounds:

- The generated crop uses the H supertile and samples translations that keep the source image rectangle inside the transformed metatile outline. If random sampling misses, it falls back to the centered crop. Tests and SVG inspection will verify this is sufficient.
- The overlap filter is intentionally tiny (`0.01%` of target tile area) to preserve coverage while avoiding numerical slivers.

## Phase 3: Full Boundary Pieces And Rendering

- Added arbitrary polygon shared-edge detection with bounds pruning for hat patch pieces.
- Added a synthetic square-ish grid for hat board metadata and tab radius sizing.
- Added `backgroundColor: '#000000'` on generated hat boards.
- Updated `PieceCanvas` to fill a background color inside the piece mask before drawing image content.
- Added a non-wrapping plane image draw path for background-filled pieces so outside-image regions remain black instead of wrapping source pixels.
- Updated SVG serialization to expand the viewBox when full piece bounds extend outside the source image rectangle.

## Phase 4: Tests Added So Far

- Added core tests for full hat geometry, tabbed hats, seeded reproducibility, non-plane rejection, and expanded SVG viewBox behavior.
- Added app tests for document-init hat validation, plane-only rejection, initial hat artifacts, and tabbed hat artifact masks.
- Verified:
  - `npm exec vitest -- run src/jigsaw/index.test.ts`
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`

Issues/workarounds:

- The image-intersection area check differed by about 0.69 pixels on a 388,800-pixel image due to floating-point clipping math, so the test uses a small absolute tolerance instead of integer precision.

## Phase 5: Final Verification

- Generated SVG samples:
  - `/tmp/hat.svg`: 42 full hat pieces for `{"pieceCount":30,"type":"hat","seed":"hat-readme"}`.
  - `/tmp/hat-tabs.svg`: 39 tabbed full hat pieces for `{"pieceCount":30,"type":"hat","tabs":true,"seed":"hat-tabs"}`.
- Verified both SVGs use expanded viewBoxes that include full boundary pieces outside the source image rectangle.
- Final commands run:
  - `npm exec vitest -- run src/jigsaw/index.test.ts examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
  - `npm run typecheck`
  - `npm run typecheck:examples`

Issues/workarounds:

- No unresolved implementation blockers found.
- There are unrelated untracked task directories in the worktree (`.tasks/05oal-hextile/`, `.tasks/05oax-puzzles-with-strangers/`); left untouched.

## Follow-Up: Outside-Image Fill Looked Wrapped

- User reported that the outside-border region still appeared to wrap instead of rendering black.
- Verified newly generated hat artifacts carry `backgroundColor: '#000000'` and full boundary geometry extends outside `imageSize`.
- Added a renderer fallback for plane boards whose concrete piece geometry extends outside the image rectangle: if `backgroundColor` is missing, render those pieces with black fill anyway. This covers hat artifacts created before the `backgroundColor` field existed.
- Root cause found after the fallback still appeared wrapped: `JigsawPieceView` accepted `backgroundColor` but did not pass it through to `PieceCanvas`, so the canvas always used the wrapped image draw branch. Fixed by passing `backgroundColor={backgroundColor}` into `PieceCanvas`.
- Re-ran:
  - `npm exec vitest -- run src/jigsaw/index.test.ts examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
  - `npm run typecheck`
  - `npm run typecheck:examples`
