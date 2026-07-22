# Research: Jigsaw Tab Offset

## Request Summary

Add a `Tab offset` configuration to the standalone jigsaw board creator. A value of `0` keeps every tab centered on its shared edge, matching current output. A value of `1` lets each tab move by a random amount up to the maximum safe displacement. Placement must be sequential because moving one tab changes the space available to later tabs.

The standalone app in `examples/app-jigsaw-creator` is only a state wrapper around the shared `JigsawBoardCreator`. The option and geometry should therefore live in `packages/react-jigsaw-app` and `packages/jigsaw`, not in the example itself.

## Current Option Flow

`JigsawCommonBoardOptions` in `packages/jigsaw/src/types.ts` contains the settings shared by Voronoi and monotile generation, including `tabs`, `seed`, and `suppressTabsBelowEdgeLengthRatio`. Tab offset belongs here if it is intended to work for both supported generation types.

Options flow through several boundaries:

- `defaultVoronoiJigsawBoardOptions()` and `defaultMonotileJigsawBoardOptions()` in `packages/react-jigsaw-app/src/artifacts.ts` create UI/game defaults.
- `JigsawBoardCreator` in `packages/react-jigsaw-app/src/JigsawBoardCreator.tsx` edits the controlled options object and renders the preview.
- `normalizeJigsawBoardOptions()` in `packages/react-jigsaw-app/src/JigsawApp.tsx` validates document-init input.
- `packages/jigsaw/src/jigsaw-board-svg.ts` independently validates JSON supplied to the SVG CLI.
- The jigsaw-with-strangers flows use the same defaults and option type, so a common option will also become part of newly created game settings even if its advanced UI is initially exposed only by the shared creator.

The board artifact stores generated masks rather than the options used to generate them. Moving tab curves does not change the artifact shape, so this should not require a `JIGSAW_BOARD_VERSION` bump.

For runtime compatibility, missing input should normalize to `0`. Existing serialized document-init options and CLI JSON do not contain the new field.

## Current Tab Generation

Tab construction is concentrated in `packages/jigsaw/src/generate.ts`:

1. `piecesFromPolygons()` identifies shared edges and calls `tabSpecsForSharedEdges()`.
2. `tabSpecsForSharedEdges()` calculates all edge midpoints and edge lengths.
3. `radiusForEdge()` limits each radius using the distance from that midpoint to every other tabbable edge midpoint, plus a board-scale spacing margin.
4. Each accepted shared edge receives one `TabSpec`, shared by the two neighboring pieces. A seeded random coin flip selects which piece owns the outward tab.
5. `pushTabSegments()` currently ignores `TabSpec.center` and recomputes `midpoint(from, to)`, so all rendered tabs are centered even though `TabSpec` already has a `center` field.
6. `tabbedMasksForPolygons()` samples finished masks for self-intersections. Unsafe tabs are made progressively shallower; their centers and radii are not changed.

The current radius pass is global but not sequential. Every radius is computed against the original midpoint array before any `TabSpec` is created. Offset placement needs a second, stateful phase after radii and suppression are known.

## Recommended Option Semantics

Use a numeric common option with a normalized range of `0..1`. `tabOffset` matches the requested UI/config name; `tabOffsetRatio` would be more consistent with fields such as `jitterRatio`, but the public name should be settled before implementation.

Recommended interpretation:

```text
actual displacement = random(0, safe maximum) * tabOffset
```

This gives exact backward-compatible geometry at `0`, exposes the full safe range at `1`, and makes intermediate slider values useful. Clamp non-finite or out-of-range generator input to the default/range, while document-init and CLI validation should reject invalid supplied values as they do for the other explicit ratios.

Both default option factories should explicitly use `0`. The creator should render a `Tab offset` slider near the `Tabs` checkbox, with `min=0`, `max=1`, and a small step such as `0.01`. Disabling the slider when `tabs` is false is appropriate because it has no visible effect, while retaining its value allows tabs to be toggled back on without losing the setting.

`commonBoardFields()` must preserve the value when switching between Voronoi and monotile board types. Catalog/upload image helpers mostly spread existing options and will preserve it automatically.

## Sequential Placement Model

Treat the current radius calculation and offset calculation as separate concerns:

- Radius selection determines the tab's size and whether the edge is tabbable.
- Offset selection moves that fixed-size tab along its edge.

After all radii are fixed, iterate accepted tab specs in deterministic shared-edge order. For the current tab:

1. Start at the edge midpoint.
2. Choose a direction along the edge using the seeded random source.
3. Compute the maximum continuous displacement in that direction before the tab reaches an edge endpoint or violates clearance from another tab.
4. Draw a random value from `0..maximum`, multiply by `tabOffset`, and commit the new center.
5. Continue to the next tab using the updated centers of earlier tabs and the midpoint centers of tabs not yet processed.

Including unprocessed tabs at their current midpoint positions prevents an early tab from occupying their starting space. Later tabs then recompute against the committed positions, which is the requested sequential behavior and preserves a valid configuration at every step.

The existing spacing model approximates tabs as circles. The offset pass can retain that model: for current tab `i` and another tab `j`, require the center distance to remain at least `radius[i] + radius[j] + margin`. Along a chosen edge ray, the first intersection with each other tab's clearance circle bounds the continuous safe displacement. The endpoint bound should also reserve the tab's along-edge footprint rather than allowing its neck/shoulder geometry to pass a vertex.

A binary search over displacement would be easy to implement, but it can skip over an unsafe interval and incorrectly accept a farther position. Since the constraints are ray/circle intersections, calculating the first positive quadratic intersection (or explicitly tracking safe intervals) is more reliable.

## Store Position Along The Edge

An absolute `Coord` is not the best durable representation for an offset tab. Shared edges can be traversed in reverse by the neighboring piece, torus contacts can have alternate `bStart`/`bEnd` coordinates, and Mobius generation creates paired mirrored contacts.

Store the center as a normalized parameter along the canonical shared edge, for example `centerT` where `0.5` is the midpoint. `pushTabSegments()` can map that parameter onto the oriented `from -> to` span, reversing it when the piece traverses the canonical edge in the opposite direction. This ensures both owners render exactly complementary curves without relying on image-space coordinates being identical.

`pushTabSegments()` must then construct the neck, shoulder, and apex around the resolved offset center instead of calling `midpoint(from, to)`. The long cubic transitions from the shared-edge endpoints to the shifted necks can remain, provided endpoint clearance prevents degenerate or backward curves.

## Periodic And Paired Edges

Plane and monotile contacts have one `TabSpec` per physical shared edge, so sequential placement is direct. Torus contacts may expose different coordinates for the second owner, reinforcing the need for `centerT` rather than an absolute center.

Mobius paired edges require extra handling. `tabSpecsForSharedEdges()` currently creates matching specs with the same radius/profile and linked `pairedEdgeId`, and tests require mirrored pair masks. Paired specs should be positioned as one placement unit:

- Move the root spec once.
- Convert its `centerT` to the paired edge using the endpoint correspondence used by the Mobius pairing (possibly `1 - centerT`).
- Reserve both resulting centers during subsequent collision checks.
- Keep later safety shallowing linked through `pairedEdgeId`, as it is today.

Moving the two paired specs independently would break mirrored piece geometry and could make the two representations of the same surface contact disagree.

## Geometry Safety

The requested "without intersecting another tab" rule is narrower than full piece-outline validity. The generator currently has two safety layers that should both remain:

- Center/radius spacing prevents nearby tab bodies from overlapping.
- Sampled mask self-intersection detection makes problematic profiles shallower on acute or irregular pieces.

Offsetting increases the chance of a tab approaching a polygon vertex or a non-tabbed side. Endpoint bounds should use the actual along-edge tab footprint, and the existing self-intersection suite should be retained across square, hex, triangle, monotile, torus, and Mobius boards. If shallow fallback is triggered frequently at high offset values, placement should also consider distance to nonincident polygon edges rather than treating shallowing as the normal solution.

Bounds need no separate redesign. They are already recomputed from the final curved masks, so shifted control points and endpoints will be included in each piece's bounds.

## Determinism And Random Consumption

Generation now uses a seeded PRNG for site jitter, tab direction, monotile joining, and related choices. Offset should use the same source so identical options and seed still produce identical boards.

Adding offset random draws can change later random decisions if those decisions share the same stream. To guarantee `tabOffset: 0` produces the exact current board, do not consume offset-specific random numbers when the normalized value is zero. A stronger design is to derive an edge-local random source from the board seed and edge id, which avoids unrelated geometry changes when an edge is suppressed, but that is a broader randomness refactor.

## Expected Code Changes

- `packages/jigsaw/src/types.ts`: add the common option.
- `packages/jigsaw/src/generate.ts`: normalize it, pass it into `piecesFromPolygons()`/`tabSpecsForSharedEdges()`, perform sequential placement, and render from an offset center parameter.
- `packages/react-jigsaw-app/src/artifacts.ts`: add `0` to both defaults.
- `packages/react-jigsaw-app/src/JigsawBoardCreator.tsx`: add the slider and preserve it in `commonBoardFields()`.
- `packages/react-jigsaw-app/src/JigsawApp.tsx`: accept missing legacy input as `0` and validate supplied input.
- `packages/jigsaw/src/jigsaw-board-svg.ts`: validate the optional legacy-compatible field and update the CLI example/docs.
- Option fixtures in unit tests and any direct `JigsawBoardOptions` object literals: add the field if it is required at the TypeScript level.

No change is needed in `examples/app-jigsaw-creator/src/main.tsx`; it already passes the controlled settings through to the shared creator and preview.

## Test Targets

### Core generator

- `tabOffset: 0` produces exactly the same board as the current centered implementation for a fixed seed.
- Missing input normalizes to centered tabs.
- A fixed nonzero value and seed is deterministic; a different seed changes offset positions.
- At least one eligible tab moves away from `centerT = 0.5` when the value is nonzero.
- Every moved tab stays within its permitted edge interval and satisfies tab-to-tab clearance.
- Sequential placement uses already moved centers; include a focused geometry fixture where an early move increases or decreases a later maximum.
- Complementary neighboring piece paths still share the same edge id and curve.
- Sampled masks do not self-intersect for square, hex, triangle, monotile, torus, and vertical/horizontal Mobius boards at `tabOffset: 1`.
- Mobius paired masks remain mirrored with nonzero offset.
- Short suppressed contacts remain straight.
- Final masks fit their recomputed bounds and SVG deduplicated-edge output still emits one whole path per shared edge.

### React and validation

- Both defaults use centered tabs.
- The creator slider displays `0`, emits changes, is disabled when tabs are off, and retains its value across toggling tabs and board type changes.
- Preview SVG geometry changes when offset changes with a seed known to produce movement.
- Document-init validation accepts legacy omission and valid `0..1` values, and rejects non-finite/out-of-range supplied values.
- CLI validation has equivalent coverage.

## Open Questions

1. Should the public field be named `tabOffset` as requested, or `tabOffsetRatio` to make its normalized semantics explicit? Recommendation: `tabOffset` for the user-facing/config contract unless consistency is preferred strongly.
    - tabOffset
2. How should direction be selected? Recommendation: choose negative/positive edge direction randomly, then sample `0..maximum` in that direction. Uniformly sampling the union of both safe intervals would avoid wasting a choice on a blocked direction but has different probability behavior.
    - sounds good
3. Does "without intersecting another tab" mean the existing circle-clearance approximation, exact Bezier-profile intersection, or full piece-outline intersection? Recommendation: retain circle clearance for placement plus the existing sampled outline safety pass.
    - let's start with circle clearance and see if it gets what we want
4. Should endpoint clearance reserve the full tab radius, the neck extent (`0.58 * radius`), or an exact bound of the Bezier profile along the edge? Recommendation: reserve the full radius; it is conservative and gives a clear geometric meaning to the tab circle.
    - sure
5. Should placement test all remaining tabs at their current midpoint, as recommended, or only already placed tabs? Testing all current positions preserves validity throughout the sequential pass and prevents early tabs from consuming an unplaced tab's initial location.
    - all
6. For Mobius paired edges, does mirrored placement map `centerT` directly or as `1 - centerT`? This should be confirmed from the paired endpoint orientation and locked down with mirrored-mask tests.
    - whatever results in mobius invariants being preserved
7. Should the control appear for both Voronoi and monotile boards? Recommendation: yes, because tabs and tab generation are already common to both option types.
    - yes
8. Should changing the offset consume the same seeded random stream and potentially alter tab directions, or should offset randomness be edge-local so only positions change? Recommendation: edge-local randomness if stable visual comparison across slider changes is desired; otherwise the smaller shared-stream change is acceptable.
    - same seeded stream
