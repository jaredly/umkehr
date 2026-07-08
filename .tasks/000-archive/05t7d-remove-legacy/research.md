# Research: Remove Jigsaw Legacy Board Options

## Goal

Remove `JigsawLegacyBoardOptions` and the related legacy jigsaw generation surface.

The important distinction is between:

- legacy generation API compatibility: loose options, piece-count overloads, `rectangular`/`hat`/`hex` aliases, and grid defaults;
- legacy serialized board compatibility: loading older saved board artifacts that lack fields such as `bounds`, `surfaceSize`, or `mobiusOrientation`.

The first is the target of this task. The second should probably stay unless the task is intentionally breaking saved jigsaw document imports.

## Relevant Files

- `src/jigsaw/types.ts`
- `src/jigsaw/generate.ts`
- `src/jigsaw/index.ts`
- `src/jigsaw/index.test.ts`
- `src/jigsaw/README.md`
- `src/jigsaw/jigsaw-board-svg.ts`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsawImageProcessing.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`

Prior context:

- `.tasks/05spg-jigsaw-board-creator/plan.md`
- `.tasks/05spg-jigsaw-board-creator/implementation-log.md`
- `.tasks/05spg-jigsaw-board-creator/research.md`

The previous board-creator plan explicitly chose a breaking core generator API: use a required tagged union and do not preserve `rectangular`, `hat`, `hex`, `grid`, or piece-count preset options. The current code still has compatibility paths, so this task looks like finishing that cleanup.

## Current Core State

`src/jigsaw/types.ts` already has the intended required tagged union:

```ts
export type JigsawBoardOptions =
    | JigsawMonotileBoardOptions
    | JigsawVoronoiBoardOptions;
```

The same file still exports legacy types:

```ts
export type JigsawLegacyGenerationType = JigsawGenerationType | 'rectangular' | 'hat' | 'hex';

export type JigsawLegacyBoardOptions = {
    pieceCount?: number;
    grid?: JigsawGrid;
    type?: JigsawLegacyGenerationType;
    // ...
};
```

`src/jigsaw/generate.ts` still accepts both APIs:

```ts
export function generateJigsawBoard(options?: JigsawBoardOptions | JigsawLegacyBoardOptions): JigsawBoard;
export function generateJigsawBoard(
    pieceCount: JigsawPieceCount,
    options?: JigsawLegacyBoardOptions,
): JigsawBoard;
```

The implementation routes through `resolveJigsawBoardOptions(...)`:

- `number` input becomes a legacy rectangular/grid board.
- Full `monotile` and `voronoi` options go through the new generator path.
- Loose objects fall back to `resolveLegacyJigsawBoardOptions(...)`.
- `type: 'hat'` maps to `type: 'monotile'`.
- `type: 'hex'` maps to `type: 'voronoi'` with `fundamentalShape: 'hex'`.
- missing/unknown type maps to the old rectangular generator.

This means `generateJigsawBoard(12)`, `generateJigsawBoard(30, {tabs: true})`, and `generateJigsawBoard({grid: {cols: 7, rows: 2}, imageSize: ...})` still compile and run.

Related core exports that exist mostly for this compatibility layer:

- `JigsawLegacyGenerationType`
- `JigsawLegacyBoardOptions`
- `JigsawPieceCount`
- `gridForPieceCount(...)`
- `isJigsawPieceCount(...)`

`JigsawPieceCount` and the grid helper are not necessarily named "legacy", but they are tied to the old piece-count preset API.

## Current App Wrapper State

`examples/react-crdt/src/apps/jigsaw/artifacts.ts` wraps the core generator and still exposes an app-local compatibility API:

```ts
export type JigsawGenerationType = CoreJigsawGenerationType | 'rectangular' | 'hat' | 'hex';

export type LegacyJigsawBoardOptions = {
    type?: JigsawGenerationType;
    surface?: JigsawSurface;
    mobiusOrientation?: JigsawMobiusOrientation;
    tabs?: boolean;
    seed?: string | number;
    imageSize?: {width: number; height: number};
    image?: JigsawImageRef;
    imageName?: string;
};
```

The wrapper overloads `generateJigsawBoard(...)` and `initialJigsawArtifacts(...)`:

- full `JigsawBoardOptions` path already calls `generateCoreJigsawBoard(coreOptions)`;
- piece-count path calls `optionsFromLegacyPieceCount(...)` for app metadata, but still calls `generateCoreJigsawBoard(input, options)` for the actual geometry.

If the core legacy overload is removed, the wrapper can either:

1. keep an app-local compact/preset shim and call `generateCoreJigsawBoard(optionsFromLegacyPieceCount(...))`;
2. remove the compact/preset shim too and require full `JigsawBoardOptions` everywhere in the app.

The previous implementation log says an app-local piece-count shim was intentionally retained for unrelated jigsaw-strangers and older call sites, while the core API was supposed to drop old overloads. That suggests option 1 is the likely intended boundary.

## Serialized Artifact Compatibility

`examples/react-crdt/src/apps/jigsaw/artifacts.ts` also contains true persisted-data compatibility:

- `normalizeJigsawBoardArtifact(...)`
- `legacyRectangularBounds(...)`
- `legacySurfaceSize(...)`

These are not the same as `JigsawLegacyBoardOptions`. They let older serialized board artifacts continue to load. Existing tests cover old rectangular artifacts without `bounds` and old Mobius artifacts without `mobiusOrientation`.

Recommendation: do not remove these functions as part of this task unless saved artifact compatibility is explicitly no longer required.

## Documentation And CLI

`src/jigsaw/jigsaw-board-svg.ts` already describes the required tagged-union JSON in its usage string and calls `generateJigsawBoard(options)`.

`src/jigsaw/README.md` still documents the old piece-count form:

```ts
const board = generateJigsawBoard(30, {
    type: 'voronoi',
    tabs: true,
    seed: 'example',
});
```

That README should be updated when the legacy overloads are removed.

## Likely Implementation Path

1. Decide the boundary between core removal and app-local preset compatibility.

2. In `src/jigsaw/types.ts`, remove:
   - `JigsawLegacyBoardOptions`
   - `JigsawLegacyGenerationType`
   - likely `JigsawPieceCount` if core no longer exposes piece-count presets.

3. In `src/jigsaw/generate.ts`, make the core API accept full options only:

   ```ts
   export function generateJigsawBoard(options: JigsawBoardOptions): JigsawBoard {
       return generateResolvedJigsawBoard(normalizedOptions(options));
   }
   ```

   The normalizers can stay if they are still useful for bounding numeric fields, but they should no longer fill in missing legacy fields from loose objects.

4. Remove legacy resolution code:
   - `resolveJigsawBoardOptions(...)`
   - `resolveLegacyJigsawBoardOptions(...)`
   - `legacyShapesAcross(...)`
   - old rectangular branch and `ResolvedRectangularJigsawBoardOptions`, if no supported full-option path still uses them.

5. Remove or privatize old piece-count helpers:
   - `gridForPieceCount(...)`
   - `isJigsawPieceCount(...)`
   - `DEFAULT_JIGSAW_PIECE_COUNT`

6. Update `src/jigsaw/index.ts` exports.

7. Update `src/jigsaw/index.test.ts` to use full `JigsawBoardOptions` fixtures. Existing rectangular tests can probably become zero-jitter square Voronoi tests, but see open questions below.

8. Update `src/jigsaw/README.md` examples to use full tagged-union options.

9. If keeping app-local compact creation, update `examples/react-crdt/src/apps/jigsaw/artifacts.ts` so number/preset overloads generate full core options first, then call `generateCoreJigsawBoard(fullOptions)`. Consider renaming `LegacyJigsawBoardOptions` to a non-legacy app-local name if the task is meant to remove legacy type names, not just core legacy API.

10. Update `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts` based on the chosen boundary:
    - if app-local compact creation stays, app tests can keep many existing `generateJigsawBoard(12)` calls through the wrapper;
    - if it goes away, many tests and document-init paths need full options.

## Behavioral Risks

Removing the legacy core path changes behavior if the app wrapper simply calls `generateCoreJigsawBoard(optionsFromLegacyPieceCount(...))`.

Specific risks:

- Current core legacy `generateJigsawBoard(12, {surface: 'mobius'})` defaults Mobius orientation to `horizontal`.
- `optionsFromLegacyPieceCount(...)` currently defaults Mobius orientation to `vertical` when building app metadata.
- Current core legacy `type: 'hat'` maps to `monotile` with `clipToBoard: false`.
- `optionsFromLegacyPieceCount(...)` maps app-local `type: 'hat'` to `clipToBoard: true`.
- Current rectangular generator has dedicated rectangular seam logic. Replacing it with zero-jitter square Voronoi should be verified for torus/Mobius neighbors, tab geometry, packing tests, and expected piece counts.

These differences should be resolved intentionally before deleting the old core resolver.

## Suggested Verification

Focused checks:

```sh
npm run typecheck
npm exec vitest -- run src/jigsaw/index.test.ts examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
```

If package exports are touched:

```sh
npm run build
npm exec vitest -- run src/package-smoke.test.ts
```

The jigsaw tests are large, but they are the main regression net for generated geometry, artifact normalization, document initialization, and gameplay assumptions.

## Open Questions

1. Should this remove only the core public `JigsawLegacyBoardOptions` API, or also the app-local `LegacyJigsawBoardOptions` and compact piece-count creation flow?
- yeah the LegacyJigsawBoardOptions should be removed as well

2. Should core keep `JigsawPieceCount`, `gridForPieceCount(...)`, and `isJigsawPieceCount(...)` as utility exports, or are they considered part of the legacy piece-count API?
- yeah let's ditch those too

3. Should `generateJigsawBoard()` with no arguments disappear completely, or should the package expose an explicit default-options helper for callers that want a stock board?
- the defaultVoronoiJigsawBoardOptions() think looks fine

4. Should the dedicated rectangular generator be deleted, or should it remain private behind an app-local preset shim for exact old rectangular behavior?
- delete it

5. If app-local compact creation stays, what should its default Mobius orientation be after core legacy removal: preserve current generated geometry (`horizontal` for stock compact Mobius), or use the app wrapper's current metadata default (`vertical`)?
- delete

6. If app-local `hat` presets stay, should they preserve current core legacy geometry (`clipToBoard: false`) or app wrapper metadata (`clipToBoard: true`)?
- delete

7. Do `rectangular`, `hat`, and `hex` labels remain valid UI/document-init preset names, or should user-facing creation now expose only `monotile` and `voronoi`?
- delete

8. Should runtime validation reject incomplete objects passed to `generateJigsawBoard(...)`, or is TypeScript's `JigsawBoardOptions` type enough for the core API?
- the cli should validate inputs

9. Should this task add a type-level/public API smoke test to prevent `JigsawLegacyBoardOptions` and `JigsawLegacyGenerationType` from being re-exported again?
- just delete the types
