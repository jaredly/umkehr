# Mobius Jigsaw Snap Bugs

This note summarizes the Mobius-board snap bugs reproduced from exported jigsaw snapshots and the fixes applied around snap-position collection, layout authority, and snapshot metadata.

## Background

Mobius jigsaw layout keeps persisted positions for individual pieces even after pieces are connected into a larger component. At render time, the app chooses one authoritative persisted position for each component, then derives the rest of the component from graph connections.

That authority choice is especially important on Mobius boards because a component can have:

- a board/surface embedding,
- an outer-table embedding,
- mirrored or paired Mobius positions,
- stale persisted positions from earlier states that are no longer visually authoritative.

Snap detection must use the same coordinate-space embedding the user is seeing during a drop. The recurring bug was that snap detection sometimes used a different embedding, or filtered the relevant embedding out.

## Fixture: `mobius.json`

### Symptom

Two three-piece columns were placed next to each other outside the board. They visually aligned and should have snapped through:

- `0:1`
- `3:4`
- `6:7`

No snap candidates were produced.

### Cause

The target column had persisted outer positions, but the layout could still classify or derive parts of the connected Mobius component from stale surface-side state. The old snap search for an outer drop only considered positions whose layout space was already `outer`, plus the dragged positions.

That meant the target component's valid outer embedding was not always present in `allPositions` for snap detection.

### Fix

`positionsForSnap` was moved into shared jigsaw logic and taught to rebuild outer snap positions from persisted outer anchors:

- include normal outer layout positions,
- for each component with a persisted outer anchor, derive that component in outer space with `positionsForComponent`,
- overlay local/dragged positions last.

The regression test asserts the exported `mobius.json` state produces candidates for `0:1`, `3:4`, and `6:7`.

## Fixture: `mobius2.json`

### Symptom

After the first column snap, a large board/surface component and a two-piece board component were visually adjacent and should have snapped through:

- `1:2`
- `4:5`

No snap occurred.

### Cause

The merged component still contained older persisted surface positions. Without metadata, layout fallback tie-breaking could select a stale anchor, producing a surface embedding that did not match the board-space position the user was looking at.

Even when the rendered layout looked correct, the snap search did not have a reliable surface-space reconstruction path analogous to the new outer-space one.

### Fix

Surface snap collection now also considers persisted surface anchors for multi-piece components:

- start with the layout's surface positions,
- rebuild multi-piece components from a persisted surface anchor,
- overlay local/dragged positions last.

The regression test asserts the exported `mobius2.json` state produces candidates for `1:2` and `4:5`.

## Snapshot Metadata

### Symptom

The first downloaded snapshots contained only materialized app state:

- board
- image metadata
- current `state.positions`
- current `state.connections`

That was enough to make useful tests, but not enough to faithfully reproduce live layout authority decisions.

### Cause

The live app already uses CRDT metadata to compute `positionVersions`. Those per-piece timestamps decide which persisted position is authoritative when a component has multiple persisted positions.

The exported JSON did not include this metadata, so fixture tests had to fall back to deterministic depth/index tie-breaking. That can choose a different anchor than the live document chose.

### Fix

The state snapshot export now writes version `2` and includes:

```json
"positionVersions": {
  "0": "...",
  "4": "..."
}
```

The tests load this optional field and pass it into `buildPuzzleLayout`. Old version-1 fixtures still work; new fixtures are higher fidelity.

## Fixture: `mobius3.json`

### Symptom

A large board component and one lone board piece were visually adjacent and should have snapped through the lone piece's Mobius-adjacent edges:

- `5:8`
- `7:8`

No snap occurred.

### Cause

This fixture included `positionVersions`, which exposed a live-path bug: the normal render layout used version metadata, but the pointer-up/drop path rebuilt `latestLayout` without passing `positionVersions`.

That made snap detection choose a stale component anchor during the drop, even though rendering had chosen the current versioned anchor.

A second issue was that surface fallback reconstruction could overwrite versioned layout positions with stale persisted anchors. Single-piece components could also be rebuilt from persisted positions unnecessarily, which risked resurrecting stale paired-side Mobius positions.

### Fix

The drop path now builds `latestLayout` with the same `positionVersions` used by render.

`positionsForSnap` now accepts `positionVersions`, and surface fallback anchor selection uses the latest persisted surface position when metadata exists. It also skips fallback rebuilding for single-piece components.

The regression test asserts the exported `mobius3.json` state produces candidates for `5:8` and `7:8`.

## Current Regression Coverage

The jigsaw unit suite now includes fixture-backed tests for:

- `mobius.json`: outer three-piece column to three-piece column snap.
- `mobius2.json`: board component to board component snap after prior connections.
- `mobius3.json`: board component to lone board piece snap using exported `positionVersions`.

The verified commands were:

```sh
npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts
npm run build
```

