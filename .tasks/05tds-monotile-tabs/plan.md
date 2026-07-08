# Plan: Monotile Tab Contacts

## Decisions

- This is a visual tab-matching fix, not an in-app snap behavior change.
- Keep jigsaw state connection keys piece-pair based (`${from}:${to}`).
- Do not add edge/contact ids to `JigsawNeighbor`.
- Keep short-fragment tab suppression using the current monotile threshold (`referenceLength * 0.08`).
- Merge contiguous collinear contacts before generating tabs.
- Focus acceptance on matching tabs between adjacent pieces. Cutting-SVG behavior should not regress, but it is not the primary acceptance target.

## Phase 1: Separate Contacts From Neighbors

Update `src/jigsaw/generate.ts` so tab generation can see every shared contact while placement/snap neighbors remain piece-pair based.

- Introduce an internal contact representation, either by extending `SharedEdge` or adding a sibling type such as `SharedContact`.
- The contact identity should include enough geometry to distinguish multiple contacts between the same two pieces, for example:
  - `a`, `b`
  - side index on each polygon
  - contact endpoints, rounded through the existing formatting/tolerance strategy
  - `bStart`/`bEnd`, `wrap`, and `flip` where needed for existing periodic/mobius paths
- Replace or supplement `sharedEdgeForPolygons(...)` with a collector that returns all overlapping side spans between two polygons instead of the first one.
- Preserve a helper for call sites that truly need first-match behavior, if any remain.
- Keep `neighborsFromSharedEdges(...)` piece-pair based:
  - dedupe neighbor entries by `(from, to)`
  - choose the first valid offset for a piece pair
  - do not emit duplicate neighbors solely because there are multiple visual contacts

The intended shape is:

- `sharedContacts`: all merged visual contacts for tab generation
- `neighbors`: one relation per adjacent piece pair for existing layout/snap behavior

## Phase 2: Collect And Merge Shared Contact Spans

Make contact collection handle monotile geometry explicitly.

- For every candidate polygon pair whose bounds may touch, compare every side pair.
- For every non-trivial `segmentOverlap(...)`, record the overlapping span, not just the piece pair.
- Track which original polygon side produced each span.
- Normalize span endpoints so reversed side order still produces the same contact.
- Merge contacts only when they are:
  - for the same two pieces
  - on the same collinear side run
  - contiguous or overlapping within tolerance
  - adjacent to the same neighboring piece pair
- Do not merge across different neighbor pieces; that is the split-side case that must produce separate tabs.
- Drop contacts below geometric epsilon, but leave tab-size suppression for Phase 3.

For monotile boards, run this before `tabSpecsForSharedEdges(...)`. If the shared-contact collector is generalized for Voronoi/periodic boards, verify it remains equivalent for existing square, hex, torus, and mobius cases.

## Phase 3: Generate Tab Specs Per Contact

Update tab spec generation so keys are contact-based rather than piece-pair-based.

- Replace `edgeKey(edge.a, edge.b)` as the tab-spec key with the new contact id.
- Replace the `visited` piece-pair set with a contact-id set.
- Preserve paired mobius behavior by mapping a contact to its paired contact when `pairedPieces` is present.
- Apply the current suppression threshold to the merged contact length.
- Keep the radius calculation based on the contact length and spacing from nearby contact centers.
- Use one `outwardPiece` per contact so both sides of a shared contact get complementary tab/socket shapes.
- If a contact is suppressed for being too short, suppress only that contact, not every other contact between the same two pieces.

This should fix both observed cases:

- Multiple contacts between the same two pieces no longer collide in the tab-spec map.
- A long side shared by two other pieces gets two separate contact specs.

## Phase 4: Emit Tabs On Subsegments

Change `tabbedPolygonToMask(...)` so a polygon side can emit zero, one, or multiple tabbed subsegments.

- Build a lookup from `(piece, polygon side index)` to the sorted tab specs that lie on that side.
- While walking a side from `from` to `to`:
  - emit a straight line from the current cursor to the next contact start
  - emit the existing cubic tab shape from contact start to contact end
  - advance the cursor to contact end
  - repeat for later contacts
  - emit the trailing straight line to `to`
- Reuse the current cubic tab shape math, but run it against the contact subsegment instead of always using the full polygon side.
- Sort subsegments by their parameter along the side so output path order remains stable.
- Skip malformed or overlapping contact specs defensively rather than producing self-crossing masks.
- Keep existing untabbed `polygonToMask(...)` behavior unchanged.

This implements the "logical split" locally during mask emission without requiring the exported polygon/mask model to gain explicit edge ids.

## Phase 5: Regression Tests

Add focused generator tests in `src/jigsaw/index.test.ts`.

- Add a monotile regression for `monotileOptions({tabs: true, seed: 'monotile-tabs'})` that verifies split-side contacts receive tabbed geometry on the long side.
- Add a regression for multiple contacts between the same two monotile pieces to verify tab specs do not collapse by unordered piece pair.
- Add a matching-shape assertion: for each tested shared contact, both adjacent pieces should have curved geometry on the same contact span, with complementary direction.
- Assert contacts below the monotile suppression threshold remain straight.
- Keep existing reciprocal-neighbor assertions passing; no duplicate neighbor entries should appear from multiple visual contacts.
- Run existing Voronoi, torus, and mobius tab tests to catch generic shared-edge regressions.

Test helpers can compute expected contacts from the untabbed board masks using the same public output shape the app sees. Avoid exporting internal generator helpers only for tests unless the public-mask assertions become too brittle.

## Phase 6: Verification

Run focused checks first:

```sh
npm exec vitest -- src/jigsaw/index.test.ts
```

Then run broader checks if the generator changes touch shared edge code used by non-monotile boards:

```sh
npm exec vitest -- examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
npm run typecheck
```

Manual visual verification is useful after tests pass:

- Generate or open a monotile board with tabs enabled.
- Inspect a split-side contact and confirm the long side has one tab per merged contact.
- Confirm both pieces sharing a contact have complementary tab/socket geometry.
- Confirm very short shared fragments remain straight.

## Non-Goals

- No jigsaw document schema migration.
- No edge-aware connection keys.
- No `JigsawNeighbor` edge/contact metadata.
- No snap candidate or drag/drop behavior changes beyond preserving the existing deduped neighbor graph.
