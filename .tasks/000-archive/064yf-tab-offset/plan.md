# Plan: Jigsaw Tab Offset

## Decisions

- Name the public option `tabOffset`.
- Use a normalized `0..1` value:
  - `0` keeps every tab centered and preserves current output.
  - For nonzero values, choose a seeded random edge direction, calculate the safe maximum in that direction, then use `random(0, maximum) * tabOffset`.
- Apply the option to both Voronoi and monotile boards.
- Use the existing circle-clearance approximation for tab-to-tab collision avoidance, followed by the existing sampled mask self-intersection safety pass.
- Reserve one full tab radius between the moved center and either shared-edge endpoint.
- Place tabs sequentially. Each placement checks already moved tabs at their committed centers and unprocessed tabs at their current midpoint centers.
- Use the existing seeded random stream for offset direction and distance.
- Preserve Mobius pairing invariants; derive whether a paired edge uses `centerT` or `1 - centerT` from its endpoint orientation and verify it with mirrored-mask tests.

## Non-Goals

- Do not implement exact Bezier-to-Bezier collision detection in the initial version.
- Do not change tab radius selection, tab profile shape, tab direction into/out of a piece, short-edge suppression, or the existing shallow-profile safety fallback except where offset placement requires data to be reorganized.
- Do not change board artifact types or bump `JIGSAW_BOARD_VERSION`.
- Do not add creator-specific state or geometry to `examples/app-jigsaw-creator`; it remains a wrapper around the shared creator.
- Do not add tab offset to persisted board geometry. It is a generation option whose result is already represented by piece masks.

## Phase 1: Add And Normalize The Option

Extend the core and app-facing option contracts before changing geometry.

Concrete work:

- Add `tabOffset: number` to `JigsawCommonBoardOptions` in `packages/jigsaw/src/types.ts` so it applies to monotile and Voronoi generation.
- Update `normalizedMonotileOptions()` and `normalizedVoronoiOptions()` in `packages/jigsaw/src/generate.ts`:
  - treat a missing/non-finite value as `0` for compatibility with legacy runtime input,
  - clamp the normalized generator value to `0..1`.
- Add `tabOffset: 0` to both default factories in `packages/react-jigsaw-app/src/artifacts.ts`.
- Preserve `tabOffset` in `commonBoardFields()` when switching between Voronoi and monotile in `JigsawBoardCreator.tsx`.
- Update direct `JigsawBoardOptions` fixtures and object literals that no longer typecheck after making the common field required.
- Keep legacy document-init/CLI payloads valid when the field is omitted.

Expected result:

- Every newly created option object has an explicit centered default.
- Existing serialized inputs without `tabOffset` continue to generate centered tabs.
- The typecheck sweep identifies every generation path that needs to carry the new common setting.

## Phase 2: Represent A Tab Center Along Its Shared Edge

Refactor tab specs so a displaced center can be rendered consistently by both owners and across periodic geometry.

Concrete work in `packages/jigsaw/src/generate.ts`:

- Replace or supplement the currently unused absolute `TabSpec.center` with a canonical normalized edge parameter such as `centerT`.
- Define `centerT = 0.5` as the current midpoint behavior.
- Add a helper that resolves a spec's canonical `centerT` onto an oriented piece span:
  - use `centerT` when the span follows the canonical shared-edge direction,
  - use `1 - centerT` when the span is reversed,
  - use `edgeEndpointsForPiece()` so alternate `bStart`/`bEnd` coordinates are respected.
- Update `pushTabSegments()` to build the necks, shoulders, apex, and control points around the resolved tab center instead of recomputing `midpoint(from, to)`.
- Leave the shared-edge endpoints and edge ids unchanged so neighboring masks remain exact complements and deduplicated SVG paths continue to work.
- Initially keep every spec at `0.5` and run existing tab tests before adding movement. This isolates representation/orientation regressions from placement errors.

Expected result:

- Centered boards are structurally and visually unchanged.
- One canonical tab position renders correctly on both neighboring pieces, including reversed and wrapped edge coordinates.

## Phase 3: Implement Sequential Safe Placement

Add a placement pass after radius calculation and short-edge suppression have produced the accepted tab specs, but before masks are rendered.

Concrete work:

- Pass normalized `tabOffset` through `piecesFromPolygons()` into tab-spec generation/placement for both generator families.
- Preserve the deterministic shared-edge/spec iteration order already used by `tabSpecsForSharedEdges()`.
- Do not consume offset-specific random values when `tabOffset === 0`; return all specs at `centerT = 0.5` so the default produces the exact current seeded board.
- For each non-paired accepted spec at nonzero offset:
  - start from its current midpoint,
  - consume one seeded random choice for negative/positive tangent direction,
  - calculate the endpoint maximum as `edgeLength / 2 - radius`, clamped to at least zero,
  - calculate the first collision distance in that direction against every other accepted tab's current position,
  - use the existing pair-specific `tabSpacingMargin()` behavior when determining required clearance,
  - require center distance of at least `current.radius + other.radius + spacingMargin`,
  - take the minimum positive bound across the endpoint and all other tabs,
  - consume a seeded random amount and commit `random() * maximum * tabOffset`, converted to `centerT`.
- Include both categories in every collision query:
  - earlier specs at their committed offset positions,
  - later specs at their current midpoint positions.
- Compute the first forbidden point along the movement ray analytically from ray/circle intersection (or explicit safe intervals). Do not use a binary search that could jump over a forbidden interval and accept a farther unsafe point.
- Keep radius and suppression decisions fixed during placement. Moving a tab changes later movement bounds, not tab sizes.
- Keep the existing `tabbedMasksForPolygons()` safety loop after placement so acute-piece self-intersections can still shallow linked profiles.

Implementation shape:

- Prefer small pure geometry helpers for:
  - canonical edge tangent and point-at-`centerT`,
  - first ray/clearance-circle intersection,
  - maximum endpoint displacement,
  - conversion from signed pixel displacement to `centerT`.
- Keep helpers internal to the jigsaw generator unless a reusable public API emerges; tab offset is an implementation detail of board generation.

Expected result:

- Offset `1` explores the full currently safe range without overlapping another tab's clearance circle.
- Each committed move changes the constraints used by the next tab.
- Offset values between `0` and `1` scale movement without changing the selected random direction or random fraction for a fixed nonzero generation path.

## Phase 4: Preserve Torus And Mobius Invariants

Handle periodic and paired specs explicitly instead of allowing the generic sequential loop to move paired representations independently.

Concrete work:

- Verify the `centerT` orientation helper against torus edges with `bStart`/`bEnd` coordinates.
- Treat a Mobius root spec and its paired spec as one placement unit:
  - consume one direction and amount decision,
  - apply the root displacement,
  - map the resulting parameter onto the paired edge according to endpoint correspondence,
  - use `centerT` directly when canonical endpoints correspond and `1 - centerT` when they are reversed.
- When computing the unit's safe maximum:
  - evaluate clearance for both root and paired candidate centers,
  - exclude the two members of the unit from treating each other as unrelated obstacles where they represent the same paired contact,
  - constrain the move by the tighter endpoint/collision bound from either representation,
  - reserve both committed centers for later placement units.
- Retain the current shared radius, outward-piece mapping, `pairedEdgeId`, and linked shallow-profile behavior.
- Cover vertical Mobius directly; cover horizontal Mobius through the existing transpose path and confirm the resulting masks remain invariant.

Expected result:

- Torus neighbors render complementary offset curves on both coordinate representations.
- Mobius mirrored pairs remain mirrored and describe one consistent surface contact at nonzero offset.

## Phase 5: Add Creator Control And Input Validation

Expose the common option through the shared creator and all external validation boundaries.

Concrete work:

- Add a `Tab offset` `SliderField` in `packages/react-jigsaw-app/src/JigsawBoardCreator.tsx` adjacent to the `Tabs` control:
  - `min={0}`
  - `max={1}`
  - `step={0.01}`
  - `value={value.tabOffset}`
  - disabled when the creator is disabled or `tabs` is false.
- Retain the stored offset when tabs are toggled off and back on.
- Show the control for both monotile and Voronoi values.
- Extend `normalizeCommonBoardOptions()` in `packages/react-jigsaw-app/src/JigsawApp.tsx`:
  - omission becomes `0`,
  - supplied values must be finite and within `0..1`,
  - the normalized return object always contains `tabOffset`.
- Extend the independent validator in `packages/jigsaw/src/jigsaw-board-svg.ts` with the same omission/range rules.
- Update the SVG CLI usage examples and `packages/jigsaw/src/README.md` option examples to show `tabOffset`.
- Avoid standalone-app changes unless a creator build exposes an import/type issue; its controlled state already uses the shared defaults and creator.

Expected result:

- The standalone creator can adjust offset and immediately preview the resulting deterministic board.
- Tabs-off state communicates that offset has no active effect without discarding the configured value.
- App and CLI boundaries agree on the valid range and legacy fallback.

## Phase 6: Core Geometry Tests

Extend `packages/jigsaw/src/index.test.ts` with focused observable coverage.

Compatibility and randomness:

- A missing `tabOffset` and explicit `tabOffset: 0` generate the existing centered geometry for a fixed seed.
- Two boards with the same nonzero options and seed are equal.
- A different seed changes tab positions.
- A seed/board fixture with eligible space moves at least one tab away from its midpoint.
- Fixed nonzero slider values consume the same number/order of offset random choices so changing only the magnitude scales the chosen movement rather than rerolling directions.

Placement and geometry:

- Derive tab centers/radii from generated cubic profiles or add a focused internal fixture around the placement helper, then assert endpoint radius clearance and pairwise circle clearance.
- Add a sequential fixture where the first committed move changes the safe maximum available to a later tab; assert the later placement uses the updated center rather than the original all-midpoint layout.
- Verify neighboring piece masks still use matching edge ids and complementary curves after movement.
- Keep short/suppressed shared contacts straight.
- Verify all final mask points/control points fit recomputed piece bounds.
- Verify deduplicated SVG output still emits one complete path for each offset shared edge.

Board-family safety matrix at `tabOffset: 1`:

- square Voronoi plane,
- hex Voronoi plane,
- acute/jittered triangle Voronoi plane,
- clipped and unclipped monotile where applicable,
- torus Voronoi,
- vertical Mobius Voronoi,
- horizontal Mobius Voronoi.

For every matrix board, retain finite geometry, reciprocal neighbors, and sampled no-self-intersection assertions. Add explicit mirrored-mask assertions for Mobius and a wrapped complementary-edge assertion for torus.

Expected result:

- Tests cover the sequential rule and clearance model directly, rather than relying only on screenshots.
- Existing tab safety and SVG/component-border guarantees remain intact.

## Phase 7: React, Validation, And Creator Tests

Update focused app tests after core geometry is stable.

Concrete work:

- In `JigsawBoardCreator.test.tsx`, assert:
  - both defaults use `tabOffset: 0`,
  - the slider is present for Voronoi and monotile boards,
  - it emits the selected value,
  - it disables while tabs are off and re-enables with its prior value,
  - it survives switching board types through `commonBoardFields()`,
  - changing it updates preview SVG geometry for a known seed.
- In `packages/react-jigsaw-app/src/jigsaw.test.ts`, extend document-init validation coverage:
  - missing legacy value succeeds and normalizes to `0`,
  - `0`, an interior value, and `1` succeed,
  - negative, greater-than-one, non-finite, and non-number values fail.
- Add/update CLI validation tests if the CLI validator has direct coverage; otherwise exercise valid and invalid JSON through its existing test seam.
- Update unrelated fixtures to include the centered default without weakening their current assertions.

Expected result:

- The new control, compatibility fallback, and external validation contract are locked down independently of core geometry tests.

## Phase 8: Verification And Visual Tuning

Run focused package tests and typechecks first:

```sh
pnpm --filter @umkehr/jigsaw typecheck
pnpm --filter @umkehr/jigsaw test
pnpm --filter @umkehr/react-jigsaw-app typecheck
pnpm --filter @umkehr/react-jigsaw-app test
```

Build the affected packages and standalone creator:

```sh
pnpm --filter @umkehr/jigsaw build
pnpm --filter @umkehr/react-jigsaw-app build
pnpm --filter @umkehr/app-jigsaw-creator build
```

Run broader example typechecks if the required common option exposes downstream object literals:

```sh
pnpm typecheck:examples
```

Browser verification:

- Start the standalone creator with `pnpm --filter @umkehr/app-jigsaw-creator dev`.
- Compare `Tab offset` at `0`, an intermediate value, and `1` with a fixed seed.
- Confirm `0` is visually identical to current centered tabs.
- Confirm nonzero values add varied positions without tabs crossing vertices or visibly overlapping.
- Exercise square, hex, triangle, and monotile boards.
- Exercise plane, torus, vertical Mobius, and horizontal Mobius previews.
- Toggle tabs off/on and switch board types to confirm the value is retained and the layout remains stable.
- Inspect narrow and desktop viewports to ensure the new slider fits the existing control panel without overlap.

If the circle model produces visible Bezier intersections despite passing circle clearance, record the failing seed/options and tighten endpoint/nonincident-edge constraints as a follow-up before considering exact curve intersection.
