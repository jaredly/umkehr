# Tessellated jigsaw implementation log

Date started: 2026-07-21

## Phase 0: Upstream prerequisites

Status: complete before implementation started.

- Verified `tessellations@0.2.0` and `tessellations-studio@0.2.0` are installed and locked.
- Verified `solveBoard` supports configurable `maxCellCount` with a 2,000-cell default.
- Verified `TessellationsStudio` exposes controlled shape and rhombus-angle props.
- The worktree already contained the dependency rename and unrelated user changes. Those changes
  are being preserved.

## Phase 1: Core option model and presets

Status: complete.

- Added the `tessellated` union branch and separated base fields from tab-specific fields.
- Moved `tessellations` ownership to `@umkehr/jigsaw` and `tessellations-studio` ownership to the
  shared React package; removed the direct standalone dependencies and stale 0.1.0 exclusions.
- Added default tessellated settings and placeholder Beetles, Snowflakes, and Leaves presets using
  straight normalized paths.
- Added public exports for tessellated types, defaults, and presets.

Issue/workaround:

- Changing package ownership made pnpm request a workspace relink. The first offline install still
  attempted supply-chain registry verification and failed DNS after recreating `node_modules`.
  Re-ran the install with approved network access; it completed using cached package contents and
  updated importer links/lock data.

## Phase 2: Core generation

Status: complete.

- Added a dedicated generator using `solveBoard` and `piecesFromSolvedBoard`.
- Defined an explicit 4,096-source-cell host budget and pass it as `maxCellCount`.
- Derive a guarded source grid around the normalized lattice origin, rotate full masks and neighbor
  offsets, include margin in board bounds, cull only wholly outside pieces, and reindex neighbors.
- Preserved complete line/cubic masks and shared edge IDs for every retained piece.
- Added core tests for all shapes, determinism, paths, origin/rotation, margin culling, neighbors,
  and resource errors.

Verification: `pnpm --filter @umkehr/jigsaw typecheck` and the full package test suite pass (61
tests).

Issue/workaround:

- The new union exposed the CLI's assumption that all board options had `tabs`; added tessellated
  JSON validation/title handling while implementing the core branch.

## Phase 3: Shared consumers

Status: complete.

- Added strict document-init validation, image/catalog sizing, artifact titles, CLI config support,
  and multiplayer title/lobby metadata for tessellated options.
- Confirmed custom paths and all placement fields remain in downloaded configs and survive artifact
  creation.
- Added validation and private-game coverage; the focused multiplayer suite passes (5 tests).

Issue/workaround:

- Downstream typechecking initially read stale package declarations. Rebuilding
  `@umkehr/jigsaw` and `@umkehr/react-jigsaw-app` refreshed `dist` and resolved it.

## Phase 4: Creator controls and Studio

Status: complete.

- Added all three board types, origin/rotation/rhombus controls, presets, useful preview errors,
  and suppression of tab/Voronoi-only controls.
- Embedded controlled `TessellationsStudio` in a responsive native dialog with transactional Apply,
  Cancel/Escape/backdrop/close behavior and focus restoration.
- Added component coverage for switching/preservation, presets, modal transactions, validation
  errors, and disabled controls. The shared React suite passes (189 tests).

Issue/workaround:

- JSDOM does not implement `dialog.showModal`, so component tests inspect the mounted dialog DOM;
  native modal visibility and focus behavior are covered in Chromium.

## Phase 5: End-to-end verification

Status: complete.

- Added standalone Chromium coverage for every shape, placement controls, presets, Studio Apply and
  Cancel, focus restoration, config download, and 390 px layout. All 4 creator tests pass.
- Added a shared document-manager smoke test that creates, opens, and renders a 99-piece
  tessellated-square puzzle; it passes in Chromium.
- Verified production builds for the shared React package and standalone creator, plus typechecks
  for the core, shared React, creator, strangers app, and E2E packages.

Issues/workarounds:

- Playwright selectors for Margin and Seed initially matched their related color/randomize controls;
  changed the tests to exact roles/names.
- Port 5173 was occupied during the document smoke run; used port 5200.
- The in-app browser connector failed to initialize (`Cannot redefine property: process`). Browser
  behavior and mobile bounds were instead verified by the repository's Chromium Playwright tests.
- The full strangers Vitest suite still fails its existing JSDOM canvas/WebRTC-dependent
  `saves local board edits back to the private game` test while waiting for `Clue`. The focused
  tessellated private-game suite, app typecheck, and all other files in that run pass; no workaround
  or unrelated test change was made.

Final status: implementation complete.

## Follow-up: Shape-specific preset catalog

Status: complete.

- Made `jigsawTessellationPresets` a shape-keyed catalog for `hex`, `square`, and `rhombus`.
- Derived the public preset ID type, defaults, UI options, and runtime validator from that catalog;
  adding or removing entries no longer requires changes elsewhere.
- Shape changes now reload the selected preset's paths from the target shape, or use that shape's
  first preset when the ID is unavailable. Custom Studio paths remain custom across shape changes.
- Preserved the authored Beetles path under the hex catalog; other shape/path entries remain
  independent placeholders.
- Added catalog-driven and shape-switch tests. Core tests (61), shared React tests (194), builds,
  consumer typechecks, and the focused Chromium tessellation workflow pass.

Issue/workaround:

- Running core and React builds concurrently caused a transient missing-module failure while the
  core build cleaned `dist`. Re-ran builds in dependency order; both passed.
