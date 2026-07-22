# Implementation Log: Jigsaw Tab Offset

## Phase 1: Option Contract

- Added required common `tabOffset` option with generator normalization to `0..1` and a missing/non-finite fallback of `0`.
- Added centered defaults for Voronoi and monotile creation and preserved the setting across board-type switches.
- Next: use the resulting typecheck errors to update direct option fixtures, then refactor centered tab rendering around `centerT`.

## Phase 2: Canonical Tab Centers

- Replaced the unused absolute tab center with `centerT`, initially fixed at `0.5`.
- Rendering now maps `centerT` through each owner's oriented edge endpoints, including alternate periodic endpoints, while reusing the same orientation decision for endpoint profile scales.
- Issue: `react-jigsaw-app` initially saw stale built declarations from `@umkehr/jigsaw`; the core package must be built before downstream typechecking after the option contract changes.

## Phases 3-4: Sequential And Periodic Placement

- Added a post-radius sequential placement pass using analytic ray/circle entry distances, full-radius endpoint clearance, and all accepted tabs at their current committed positions.
- Nonzero offset consumes seeded direction and distance draws per placement unit; zero offset consumes none and retains existing output.
- Mobius linked specs are moved as one unit with reversed canonical displacement and share the tighter safe bound from both representations.
- The existing sampled self-intersection/shallowing pass remains the final geometry safety layer.

## Phase 5: Creator And Validation

- Added a common `Tab offset` slider (`0..1`, step `0.01`) that is disabled while tabs are off but retains its value.
- Document-init and CLI validation accept legacy omission as centered and reject explicit values outside `0..1`.
- Updated SVG CLI and package README examples.

## Phases 6-7: Coverage

- Added centered legacy compatibility, deterministic nonzero movement, and full-offset safety coverage across square/hex/triangle/monotile/torus/vertical-Mobius/horizontal-Mobius boards.
- Added creator tests for defaults, editing, tabs-off retention, both board families, and preview geometry changes.
- Added document-init validation cases for omission, boundaries, interior values, and invalid ranges.
- Issue: one exact document-init normalization assertion failed because the validator correctly materializes legacy omission as `tabOffset: 0`; updated the shared test fixture to model the normalized common option explicitly.
- Extended the standalone Playwright suite to verify SVG geometry changes, tabs-off value retention, and mobile viewport fit.
- Added a black-box regular-board test that reconstructs tab circles from generated cubic masks and checks endpoint plus pairwise clearance at maximum offset.
- Issue: Playwright's non-exact `getByLabel('Tabs')` also matched `Suppress small tabs`; switched the E2E interaction to the exact checkbox role selector.

## Phase 8: Verification

- `@umkehr/jigsaw`: typecheck, 51 tests, and build pass.
- `@umkehr/react-jigsaw-app`: typecheck, 181 tests, and build pass.
- Standalone creator build and the full examples typecheck pass.
- Standalone creator Playwright project passes both desktop interaction and mobile-fit tests (2 tests).
- Browser-tool issue: the in-app browser runtime failed to initialize with `Cannot redefine property: process`. Used the repository's Playwright standalone suite for browser verification instead; no product workaround was needed.
- Issue: running the workspace formatter introduced broad pre-existing style churn. Rebuilt the semantic patch on the original file formatting and reverified it to keep the change narrowly scoped.
- Known limitation from the agreed scope: collision placement uses circle clearance plus sampled outline self-intersection checks, not exact Bezier intersection. The tested maximum-offset board matrix produced no sampled self-intersections.

## Follow-up: Creator Debug Overlay

- Added a local `Show debug` / `Hide debug` toggle to the creator preview.
- Green points show Voronoi sites; dashed red circles show the tab clearance circles reconstructed from generated shared-edge cubic runs.
- Kept debug geometry out of persisted board artifacts and downloaded SVGs.
- Issue: the standalone browser initially loaded the previous workspace package build, so the debug button was absent. Rebuilt `@umkehr/react-jigsaw-app` before the creator and the Playwright flow passed.

## Follow-up: Offset Bias

- Changed the offset fraction from uniform `rand()` to `sqrt(rand())`, raising the average movement from 50% to about 67% of the sequentially safe maximum while retaining the same seeded stream and safety bounds.

## Follow-up: Config Download

- Added a `Download config` preview action that saves the exact controlled board options as pretty-printed `jigsaw-board-config.json` for issue reproduction.
- The action remains available when creator controls are disabled, matching SVG download behavior.
- Issue: the first Playwright assertion treated `suggestedFilename()` as a property; corrected it to call the download API method.

## Follow-up: Low-jitter Tab Size

- For Voronoi boards with `jitterRatio < 0.2` and nonzero offset, tab radii now scale by `1 - 0.15 * tabOffset`.
- This preserves current size at offset `0`, shrinks tabs by at most 15%, and gives sequential placement more interior clearance. Monotile and Voronoi boards at jitter `0.2` or above are unchanged.
