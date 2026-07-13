# Plan: Connected Component Outer Borders

## Decisions

- The mode is controlled by an in-code constant, on by default.
- The mode may stay as a long-lived feature gate and may later become a user-visible toggle.
- A border segment is internal when it belongs to a board-generated shared edge and the pieces on both sides are in the same connected component.
- This should hide shared physical edges for same-component neighbors, not only edges represented by explicit connection records.
- Edge IDs should be produced during jigsaw board generation rather than inferred only in the renderer.
- The helper should live in the core `src/jigsaw` API so export/rendering code can share the geometry contract.
- The behavior should apply to plane, torus, Mobius, outer-board, and sub-board rendering.
- Torus and Mobius wrap/seam shared edges should also be treated as internal when connected.
- Per-piece image clipping, hit testing, dragging, focus, and accessibility should remain per piece.

## Phase 1: Core Edge Metadata

Goal: make generated boards carry enough stable edge identity to distinguish shared internal edges from exterior edges.

1. Extend the core jigsaw types in `src/jigsaw/types.ts`.
   - Add optional edge metadata to `PathSegment`, likely `edgeId?: string`.
   - Keep it optional so existing serialized boards and tests without metadata remain valid.
   - Do not change the meaning of `to`, `control`, `control1`, or `control2`.

2. Assign shared-edge IDs in `src/jigsaw/generate.ts`.
   - Add an `id` to generated `SharedEdge` records after merging/deduplicating shared edges.
   - IDs should be deterministic for a generated board and identical on both pieces that share the edge.
   - Include wrap/flip identity in the ID source so periodic seam edges do not collide with ordinary same-piece-pair edges.

3. Propagate edge IDs into generated masks.
   - For non-tabbed masks, mark each mask segment that lies on a shared edge with that shared edge's `edgeId`.
   - For tabbed masks, mark every emitted line/cubic segment that belongs to the shared edge with the same `edgeId`, including the straight shoulders around the tab.
   - Boundary-only segments may omit `edgeId` or use unique boundary IDs; the border helper only needs shared IDs to hide internals.

4. Preserve edge IDs through Mobius mirroring.
   - `mirrorMobiusPieces(...)` currently mirrors mask geometry. Ensure copied/mirrored segments retain the corresponding shared edge ID.
   - Verify paired Mobius seam/loop relationships still produce matching edge IDs on both visible sides.

5. Update artifact normalization in `examples/react-crdt/src/apps/jigsaw/artifacts.ts`.
   - `isPathSegment(...)` already tolerates extra fields structurally, but type/normalization should intentionally preserve `edgeId`.
   - Keep legacy board loading valid when masks do not include edge metadata.

## Phase 2: Public Border API

Goal: provide a pure helper that returns visible per-piece stroke paths for a set of connected components.

1. Add a core helper module, for example `src/jigsaw/edges.ts` or `src/jigsaw/borders.ts`.
   - Export it through `src/jigsaw/index.ts`.
   - Suggested API shape:

     ```ts
     export function componentOuterBorderPaths(
         board: JigsawBoard,
         components: readonly (readonly number[])[],
     ): Map<number, string>;
     ```

2. Build internal edge ownership from mask metadata.
   - Scan each piece mask for `edgeId`.
   - Build `edgeId -> pieces` ownership.
   - For each component, treat an `edgeId` as internal when two or more owners for that edge are in the same component.
   - Hide those segments for all same-component owners.

3. Emit stroke paths without changing full mask paths.
   - Keep `svgPathForMask(...)` as the full closed path for clipping and hit-testing.
   - Add a helper that emits one or more open SVG subpaths for only visible mask segments.
   - Use segment start/end points, not string parsing, so hidden middle segments do not corrupt the path.
   - Handle wraparound runs at the first/last mask segment cleanly.

4. Add a legacy fallback.
   - For boards without edge IDs, fall back to the existing geometric reversed-edge matching logic from `src/jigsaw/svg.ts`.
   - Prefer moving reusable edge primitives out of `svg.ts` so both SVG export and this helper share one implementation.
   - This keeps old saved boards from regressing to full inner-line rendering.

5. Keep the cutting/export SVG behavior stable.
   - `jigsawBoardToSvg(...)` can continue using its current deduplicated-edge behavior or be refactored onto the shared edge primitives.
   - Existing SVG export tests should continue to pass.

## Phase 3: Core Tests

Goal: prove the API handles tabs, components, and surface seams before wiring it into React.

1. Add tests in `src/jigsaw/index.test.ts` or a focused new jigsaw test file.
   - Generated shared edges have IDs on both neighboring piece masks.
   - A disconnected board returns full per-piece border paths.
   - A two-piece connected component hides the one shared edge on both pieces.
   - A fully connected rectangular board leaves only the outer puzzle rectangle.
   - Tabbed shared edges hide all cubic and straight segments belonging to that edge.

2. Add surface coverage.
   - Torus wrap neighbors share an edge ID and hide that edge when in one component.
   - Mobius seam/paired neighbors share an edge ID and hide that edge when in one component.

3. Add legacy coverage.
   - Strip `edgeId` fields from a generated board and verify the fallback still hides same-component shared edges.

## Phase 4: React Board Integration

Goal: make `examples/react-crdt` render component-level outer borders without changing interaction behavior.

1. Add the in-code constant near the other render constants in `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`.

   ```ts
   const drawOnlyConnectedComponentOuterBorders = true;
   ```

2. Compute component border paths in `JigsawBoard`.
   - Use `useMemo` with `board` and `layout.components`.
   - When the constant is `true`, call the new core helper.
   - When the constant is `false`, preserve current full-mask border rendering.

3. Thread a `borderPath` prop through rendering.
   - `renderPiece(...)` passes `borderPath={componentBorderPaths.get(index)}`.
   - `JigsawPieceViewProps` includes `borderPath?: string`.
   - `JigsawPieceSvg` uses the full path for the clip path and hit path, but uses `borderPath ?? fullPath` for `.jigsawPieceBorder`.
   - If the computed border path is empty, skip rendering `.jigsawPieceBorder` for that piece.

4. Update memo comparison.
   - Include `borderPath` in `areJigsawPieceViewPropsEqual(...)`.
   - This is required so pieces update immediately when snapping changes component membership.

5. Keep all render spaces on the same path.
   - The same per-piece border path should apply to plane, outer, torus, Mobius copies, and sub-board pieces.
   - Do not special-case hit testing or drag behavior.

## Phase 5: React / Browser Tests

Goal: cover the visible behavior and the interaction invariants.

1. Add focused React or smoke coverage in `examples/react-crdt`.
   - Initial disconnected jigsaw still renders one border path per piece.
   - After connecting two pieces, the shared inner border is absent.
   - The piece hit path still uses the full piece shape.

2. Add or extend Playwright coverage in `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`.
   - Snap/connect two visible pieces.
   - Inspect SVG border paths or screenshot/pixel-check the joined edge if DOM-only assertion is too brittle.
   - Assert the joined component remains draggable from either piece.

3. Add surface smoke coverage if practical.
   - Torus or Mobius connected wrap/seam pieces should not show the internal seam edge.
   - Sub-board rendering should use the same no-inner-lines mode.

## Phase 6: Verification

Run focused core tests from the repo root:

```sh
npm exec vitest -- run src/jigsaw/index.test.ts
```

Run focused example unit tests from `examples/react-crdt`:

```sh
npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts
```

Run the focused browser smoke test from `examples/react-crdt`:

```sh
npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts
```

Run typechecks if the public jigsaw API or example imports changed:

```sh
npm run typecheck
npm run typecheck:examples
```

## Implementation Notes

- Prefer metadata-driven hiding from generated edge IDs. Use geometric matching only as fallback for legacy boards.
- Avoid parsing SVG `d` strings. Work from typed path segments and emit SVG strings at the edge of the API.
- Keep the old full-path rendering reachable through the constant for easy visual comparison.
- Do not change the CRDT schema or connection model for this task.
- Be careful with existing dirty worktree edits in `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx` and related tests. Merge around them rather than reverting unrelated changes.
