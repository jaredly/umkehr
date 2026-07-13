# Implementation Log: Gentle Tabs For Acute Pieces

## Phase 1: Regression And Geometry Test Harness

- Started by adding sampled self-intersection coverage around the known acute triangle repro.
- Added focused coverage for the `seed: 14` high-jitter triangle Voronoi repro, plus a representative sampled sweep over square, hex, triangle, monotile, torus, and Mobius tabbed boards.
- Ran `npm exec vitest -- run src/jigsaw/index.test.ts`; the new checks fail as expected before the generator fix.
  - Exact repro: piece `12` intersects between sampled pieces of mask segments `1` and `12` around `(583.784, 117.058)`.
  - Broader sweep also caught a boundary triangle case around `(48.562, 0)`.

## Phases 2-3: Tab Profile Refactor And Endpoint Gentleness

- Extended internal `TabSpec` data with `startScale`, `endScale`, `profileScale`, and optional `pairedEdgeId`; no public jigsaw types were changed.
- Changed tab generation so neck depth and handles are based on `tab.radius` and scale values instead of growing from endpoint-to-tab-start distance.
- Added angle-derived endpoint gentleness from the source polygons. Acute endpoints taper toward a shallow nonzero scale, and Mobius paired specs share compatible scale values.
- Workaround: for paired Mobius edges, the initial endpoint scale is conservatively collapsed to the minimum of both paired edges' endpoint scales. This may make some paired tabs subtler than strictly necessary, but keeps mirrored pairs compatible.

## Phase 4: Adaptive Safety Pass

- Added an internal sampled self-intersection check during tabbed mask generation.
- If a generated piece still self-intersects, the implicated tab `edgeId`s are shallowened and all tabbed masks are rebuilt. Ambiguous intersections fall back to shallowing all tab specs on that piece.
- Paired specs are shallowened together via `pairedEdgeId`.
- Ran `npm exec vitest -- run src/jigsaw/index.test.ts`; all 46 jigsaw tests pass.

## Phase 5: Contract Preservation

- Kept public jigsaw output types unchanged. The new safety metadata is internal to `generate.ts`.
- Kept short-edge tab suppression behavior unchanged; the shallow-curve fallback only affects edges that already qualified for tabs.
- Preserved deterministic generation by using only geometry-derived scale values and a fixed bounded safety loop. No new random calls were introduced.
- Preserved edge IDs by continuing to tag every emitted tab cubic with the shared edge ID.
- Preserved Mobius paired behavior by sharing conservative endpoint/profile scales across paired tab specs and by keeping the existing mirrored-mask tests passing.

## Phase 6: Verification

- `npm exec vitest -- run src/jigsaw/index.test.ts` passed: 46 tests.
- `npm run typecheck` passed.
- `git diff --check` passed.
- `npm run test` failed in unrelated example/catalog/private-game areas after the build completed.
  - Examples include catalog metadata count expectations (`98` expected, `139` actual), default/current board expectations (`12` expected, `80` actual), private-game title expectations, WebRTC/jsdom environment failures, and pre-existing jigsaw-strangers copy text expectations.
  - The focused core jigsaw tests added for this task passed before the full-suite attempt.
