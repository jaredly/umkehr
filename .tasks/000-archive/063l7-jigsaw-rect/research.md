# Research: rectangular Voronoi board grids

## Scope

Add an optional `shapesDown` setting for Voronoi board creation:

- When `shapesDown` is absent, generation resolves it to `shapesAcross`.
- The shared `JigsawBoardCreator` exposes a `Shapes down` slider for Voronoi boards.
- That slider follows `shapesAcross` until the user changes `shapesDown` directly.

This is primarily a change to `packages/jigsaw` and `packages/react-jigsaw-app`, but the option type is also serialized in document-init settings and used by the standalone creator and jigsaw-with-strangers flows.

## Current Behavior

### Public options

`JigsawCommonBoardOptions` currently requires `shapesAcross`, and both monotile and Voronoi options inherit it. There is no vertical-density option.

Relevant locations:

- `packages/jigsaw/src/types.ts:58`
- `packages/jigsaw/src/types.ts:68`
- `packages/jigsaw/src/types.ts:74`

`shapesDown` should be optional and Voronoi-specific unless the task is intended to affect monotile generation too. Adding it to `JigsawVoronoiCommonBoardOptions` preserves the existing monotile contract.

### Voronoi geometry

The generator normalizes `shapesAcross`, computes one scalar edge length as `contentSize.width / shapesAcross`, and uses that length in both axes. Square cells are therefore geometrically square; their row count is derived from the image aspect ratio. For example, the existing 4-across, 720x540 test produces a 4x3 lattice.

The same scalar length controls:

- square, hex, and triangle source-cell geometry;
- jitter distance;
- tab suppression length;
- drop-area scaling (currently divided by `shapesAcross * shapesAcross`);
- horizontal Mobius generation, which transposes the board and rewrites `shapesAcross` to preserve the scalar edge length.

Relevant locations:

- `packages/jigsaw/src/generate.ts:92`
- `packages/jigsaw/src/generate.ts:168`
- `packages/jigsaw/src/generate.ts:173`
- `packages/jigsaw/src/generate.ts:189`
- `packages/jigsaw/src/generate.ts:198`
- `packages/jigsaw/src/generate.ts:364`
- `packages/jigsaw/src/generate.ts:397`
- `packages/jigsaw/src/generate.ts:405`

Resolving a missing `shapesDown` to `shapesAcross` changes this model. On a 4:3 image, 4 across and 4 down implies rectangular physical cells. This is also a behavior change for every existing Voronoi options object that omits the new field, not merely an additive control.

### Creator state

`JigsawBoardCreator` is fully controlled: it receives a `JigsawBoardOptions` value and emits complete replacements through `onChange`. The existing `Shapes across` slider updates the common field directly. There is no component-local settings state.

The option's presence can encode whether the sliders are linked:

- `shapesDown === undefined`: display `shapesAcross`; changing across leaves down absent, so both move together.
- `shapesDown !== undefined`: display the explicit value; changing across no longer changes down.
- changing the down slider writes an explicit `shapesDown`, even when its numeric value equals `shapesAcross`.

This avoids local link state that would be lost when the creator remounts and makes the behavior serializable. It does leave no way to relink the sliders unless a reset/link affordance is added.

Relevant locations:

- `packages/react-jigsaw-app/src/JigsawBoardCreator.tsx:15`
- `packages/react-jigsaw-app/src/JigsawBoardCreator.tsx:42`
- `packages/react-jigsaw-app/src/JigsawBoardCreator.tsx:112`
- `packages/react-jigsaw-app/src/JigsawBoardCreator.tsx:337`
- `packages/react-jigsaw-app/src/JigsawBoardCreator.tsx:367`

`commonBoardFields(...)` currently carries common values across Voronoi/monotile type switches. Since `shapesDown` is Voronoi-only, the implementation must decide whether switching to monotile and back clears the explicit vertical value or preserves it separately.

### Defaults and persisted input

`defaultVoronoiJigsawBoardOptions()` currently returns `shapesAcross: 10`. It can omit `shapesDown`, allowing the default creator state to remain linked. `defaultMonotileJigsawBoardOptions()` should remain unchanged.

Jigsaw document-init validation reconstructs options from unknown input in `normalizeJigsawBoardOptions(...)`. It must accept old payloads without `shapesDown`, validate a supplied value as finite and positive, and preserve it only for Voronoi options. This input is used by private/public game creation and document initialization.

The SVG CLI has separate runtime validation and should likewise accept an omitted field and reject an invalid supplied field. The README and CLI example should show or describe the optional setting.

Relevant locations:

- `packages/react-jigsaw-app/src/artifacts.ts:80`
- `packages/react-jigsaw-app/src/JigsawApp.tsx:381`
- `packages/react-jigsaw-app/src/JigsawApp.tsx:429`
- `packages/jigsaw/src/jigsaw-board-svg.ts:79`
- `packages/jigsaw/src/jigsaw-board-svg.ts:121`
- `packages/jigsaw/src/README.md:30`

The board artifact version describes generated board data, not creation options, so this optional input change does not appear to require bumping `JIGSAW_BOARD_VERSION`.

## Recommended Implementation Direction

1. Add `shapesDown?: number` to `JigsawVoronoiCommonBoardOptions`, not `JigsawCommonBoardOptions`.
2. Resolve it at the generator boundary with the same numeric normalization/clamping as `shapesAcross`: `resolvedShapesDown = normalizedShapesAcross(input.shapesDown ?? input.shapesAcross)`.
3. Keep the field absent in `defaultVoronoiJigsawBoardOptions()` so absence remains the durable "linked" state.
4. Add the Voronoi-only `Shapes down` slider immediately after `Shapes across`. Render `value.shapesDown ?? value.shapesAcross`; the across handler should not materialize `shapesDown`, and the down handler should.
5. Extend unknown-input and CLI validation to treat the field as optional but positive when present.
6. Update the source-cell geometry only after settling how rectangular scaling should apply to hexes, triangles, jitter, and tabs (see open questions).
7. For horizontal Mobius generation, swap the resolved axes in the transposed recursive call. The inner board's across count corresponds to the original down count and vice versa.
8. Revisit density-derived calculations. In particular, drop-area normalization should likely use `shapesAcross * shapesDown`; jitter and tab suppression need a documented scalar or per-axis rule.

## Downstream Effects

- `examples/app-jigsaw-with-strangers/src/newGameSettings.ts` searches only `shapesAcross` to hit target piece counts. With linked defaults and equal across/down counts, its current aspect-ratio shortcut and search bounds will no longer predict piece counts correctly. It should either search a linked value using the generator or explicitly choose a rectangular pair based on image aspect ratio.
- Test and benchmark helpers manufacture exact grids by setting image height from a scalar edge length. They should set `shapesDown` explicitly when exact row counts matter. Examples include `packages/react-jigsaw-app/src/jigsaw.test.ts`, `packages/react-jigsaw-app/scripts/jigsaw-pack-benchmark.ts`, and jigsaw-with-strangers test helpers.
- Image catalog/stock conversion spreads the options and changes only `imageSize`, so it will naturally preserve whether `shapesDown` is linked or explicit.
- Image resolution selection already calls the real generator for its piece-count estimate, so it needs no separate formula change.
- E2E helpers currently manipulate only the `Shapes across` slider to select puzzle size. While the controls are linked this remains sufficient; tests should also cover unlinking by moving `Shapes down`.

## Test Targets

### `packages/jigsaw`

- A missing `shapesDown` resolves to the documented `shapesAcross` value.
- An explicit rectangular grid produces the intended count/layout on a non-square image.
- Fractional, non-finite, zero, negative, and very large values follow the same normalization policy as `shapesAcross`.
- Rectangular square, hex, and triangle Voronoi generation remains viable with jitter and tabs.
- Plane, torus, vertical Mobius, and horizontal Mobius boards work with unequal axes; horizontal Mobius verifies the transpose/swap behavior.
- Same seed and same two densities remain deterministic.
- CLI parsing accepts omission, accepts a valid value, and rejects an invalid supplied value.

### `packages/react-jigsaw-app`

- Voronoi defaults omit `shapesDown` and render both slider outputs at the across value.
- Changing `Shapes across` while down is absent emits an option with down still absent.
- Changing `Shapes down` materializes the explicit value; later across changes do not alter it.
- Monotile boards do not render the down slider.
- Document-init validation accepts legacy options, preserves valid explicit down values, and rejects invalid ones.
- Preview piece-count metadata changes when the down slider changes.

### End to end

- The standalone creator exposes and updates `Shapes down`.
- The jigsaw-with-strangers creation flow still selects approximate small/medium/large/huge targets after its count-selection helper is updated.

## Open Questions

1. Is the intended fallback definitely `shapesDown = shapesAcross`, even though that changes existing omitted-field output from square physical cells to equal row/column density on non-square images? An alternative backward-compatible fallback would derive down from image aspect ratio, but that does not match the task wording.
    - yes. no backward compatibility needed
2. Should `shapesDown` stretch all Voronoi fundamental shapes vertically? For square sources this creates rectangles; for hex and triangle sources it creates stretched hexes/triangles. The alternative is to limit independent vertical density to the square fundamental shape.
    - yes it should stretch the others, but scaled by the shape's fundamental aspect ratio; 1/sqrt(3) for triangles and hexes
3. With unequal horizontal and vertical cell scales, should jitter be elliptical (independent x/y amplitudes) or use one scalar distance? Elliptical jitter preserves the same relative setting in each axis.
    - sure let's try it
4. Which length should control tab size and `suppressTabsBelowEdgeLengthRatio`: horizontal scale, vertical scale, the minimum, or an edge-specific scale? The minimum is conservative, while edge-specific scaling best preserves proportions but is a larger geometry change.
    - the minimum
5. Should changing an uploaded/catalog image's aspect ratio leave an explicit `shapesDown` fixed, or recompute it to keep pieces approximately square? Presence-based linked behavior suggests fixed counts, but it can substantially change piece proportions.
    - leave it fixed
6. Does the creator need a way to relink `Shapes down` to `Shapes across` after manual adjustment? Without an affordance, the only reset paths are replacing settings or switching board type if that switch clears the field.
    - sure, let's have a (link) utf8 symbol which locks them together (active by default)
7. Should an explicit `shapesDown` survive switching Voronoi -> monotile -> Voronoi? The current tagged union has nowhere valid to store it on a monotile option.
    - no
8. For the jigsaw-with-strangers simplified size presets, should the helper keep both axes linked, or choose across/down from the image aspect ratio to produce squarer pieces while targeting the requested total count?
    - yeah the simplified presets should select a whole-number shapes down that makes the pieces as square as possible
