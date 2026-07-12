# Research: Shared Jigsaw Sub-Boards

## Goal

Add docked "mobile sub-boards" to `examples/react-crdt/src/apps/jigsaw`.

The sub-boards should:

- sit outside the puzzle board and stay docked to the bottom of the viewport
- be shared CRDT state so other collaborators can see them
- have shared names
- allow pieces to be dragged onto and off of them
- be collapsed by default for each user
- keep expanded/collapsed state user-local
- allow at most two expanded sub-boards per user
- make one expanded board full width and two expanded boards split the available width
- keep expanded height user-local and draggable from the top edge

## Relevant Files

- `examples/react-crdt/src/apps/jigsaw/schema.ts`
- `examples/react-crdt/src/apps/jigsaw/model.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawMinimap.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css`
- `examples/react-crdt/src/style.css`
- `examples/react-crdt/src/lib/appRegistry.ts`
- `examples/react-crdt/src/lib/crdtApp.ts`

## Current State

`JigsawState` is currently very small:

```ts
type JigsawState = {
    positions: Record<string, Coord>;
    connections: Record<string, number>;
};

type Coord = {
    x: number;
    y: number;
    outer?: boolean;
};
```

`positions` and `connections` are shared CRDT state. The board artifact contains puzzle geometry and image data. The local tray of unplaced pieces is not shared: `JigsawPanel` and `JigsawStrangersGame` each keep a `JigsawBoardLocalLayout` in React state, and `JigsawBoard.tsx` renders those local positions as `projection.render.unplaced`.

That distinction matters for sub-boards. If sub-boards are meant to hold pieces visible to other users, pieces on sub-boards cannot be represented as local-only unplaced pieces. They need a shared location in CRDT state.

`JigsawBoard.tsx` owns most interaction state:

- viewport pan and zoom
- torus/Mobius surface pan
- local unplaced layout cleanup
- drag state
- pan state
- snap pulse animation
- piece refs and move animations

`JigsawPanel.tsx` owns higher-level local UI state:

- preview image toggle
- local unplaced layout
- stats
- clue request id

`JigsawStrangersPlaying.tsx` duplicates the same board-level local state for the standalone multiplayer experience and passes social cursor overlay props into `JigsawBoard`.

## Existing Placement Model

The current placement model has three logical spaces:

- `plane`: normal boards
- `surface`: torus/Mobius boards inside the wrapped surface
- `outer`: torus/Mobius pieces outside the wrapped surface

The key functions are in `jigsaw.ts`:

- `placementSpaceForPosition`
- `buildPuzzleLayout`
- `projectJigsawBoard`
- `projectJigsawDrag`
- `positionsForSnap`
- `snapCandidates`
- `jigsawCluePatch`
- `positionPatch`
- `outerPosition`
- `surfacePosition`

For torus/Mobius boards, `Coord.outer === true` means the persisted piece is outside the surface. For plane boards, `outer` is ignored and positions are treated as normal plane positions.

Sub-boards add a fourth placement concept, but unlike `outer`, they need an identity because there may be multiple sub-boards. A simple string space such as `'subBoard'` is not enough for snapping, rendering, and per-board grouping unless it is paired with a sub-board id.

## Data Model Direction

Add shared sub-board metadata to `JigsawState`.

A minimal shared shape:

```ts
type JigsawSubBoard = {
    name: string;
    createdAt: string;
};

type JigsawState = {
    positions: Record<string, Coord>;
    connections: Record<string, number>;
    subBoards?: Record<string, JigsawSubBoard>;
};
```

Then extend persisted piece coordinates so a piece or connected component can live in a specific sub-board:

```ts
type Coord = {
    x: number;
    y: number;
    outer?: boolean;
    subBoardId?: string;
};
```

This is the smallest schema-compatible direction at the call sites because `positions` stays the authoritative piece-location record and `positionPatch` can continue to update one piece key. It still requires layout/projection code to treat `subBoardId` as a distinct placement target and to strip or preserve it intentionally.

Important implementation detail: `positionPoint` currently returns only `{x, y}`. That behavior is useful for geometry math, but new helpers should make sub-board intent explicit:

```ts
function subBoardPosition(subBoardId: string, point: Coord): Coord {
    return {x: point.x, y: point.y, subBoardId};
}
```

Then code paths that store a drop need to choose one of:

- `surfacePosition(...)`
- `outerPosition(...)`
- `subBoardPosition(subBoardId, ...)`
- plain `{x, y}` for plane boards

## Schema And Persistence Risk

Changing `JigsawState` changes the schema fingerprint even if new fields are optional.

Local simulator and generic PeerJS document loaders do not reject documents by fingerprint before hydrating, so optional fields may be enough for old local documents there. The jigsaw-strangers private game persistence is stricter: `privateGamePersistence.ts` rejects saved games unless both `schemaVersion` and `schemaFingerprintHash` match the current `jigsawApp`.

So this feature needs an explicit compatibility decision:

- preserve old saved jigsaw-strangers games by adding a migration or relaxed compatibility path
- or bump/accept the schema break and knowingly make existing private/public saved games unloadable

If compatibility is required, a v1-to-v2 migration can default `subBoards` to `{}` and leave all existing positions unchanged.

## Rendering Direction

Render the sub-board dock as an overlay inside `JigsawBoard`, not inside `.jigsawCanvas`.

Reasoning:

- `.jigsawCanvas` is transformed by board pan and zoom.
- Sub-boards should stay docked to the viewport bottom.
- A sibling overlay can use screen pixels, not puzzle coordinates.

Suggested structure:

```tsx
<div className="jigsawViewport">
    <div className="jigsawCanvas">...</div>
    <JigsawMinimap ... />
    <JigsawSubBoardDock ... />
    {overlay?.(...)}
</div>
```

The dock can show collapsed tabs for all shared sub-boards and expanded panels only for local `openSubBoardIds`.

Local UI state should likely live above `JigsawBoard` and be passed in, because both `JigsawPanel` and `JigsawStrangersGame` instantiate the board:

```ts
type JigsawSubBoardLocalState = {
    openIds: string[];
    height: number;
};
```

The height can be one local value shared by all expanded sub-boards unless product requirements call for per-board heights. With two open boards, CSS can use a two-column grid at the same height.

The minimap currently sits at `bottom: 14px`. When sub-boards are open, the minimap should either move above the dock or the dock should reserve an inset so the two overlays do not collide.

## Drag And Drop Direction

The current `DragSpace` is only `'outer' | 'surface'`. Sub-boards need a target that carries an id.

A more scalable internal type would be:

```ts
type PlacementTarget =
    | {kind: 'plane'}
    | {kind: 'surface'}
    | {kind: 'outer'}
    | {kind: 'subBoard'; id: string};
```

The pointer conversion code in `JigsawBoard.tsx` would then answer:

- pointer is over torus/Mobius surface: `surface`
- pointer is over an expanded sub-board: `subBoard(id)`
- otherwise: `outer` or `plane`

Because pointer capture is used during drag, sub-board hit testing should be based on `clientX/clientY` and registered dock panel rects rather than only `event.target`.

Drag cases to support:

- local unplaced piece -> main board
- local unplaced piece -> sub-board
- main board piece/component -> sub-board
- sub-board piece/component -> main board
- sub-board piece/component -> another sub-board
- sub-board piece/component -> new position within the same sub-board

When a local unplaced piece is dropped onto a sub-board, dispatch a shared position patch with `subBoardId` and remove that piece from `localLayout`, matching the existing pattern for dropping local pieces onto a shared board space.

When a piece leaves a sub-board, dispatch a normal surface/outer/plane position patch that does not retain `subBoardId`.

## Layout And Projection Work

`buildPuzzleLayout` should classify a component anchored by a `subBoardId` position as sub-board placed. Connected pieces should derive their relative positions in that same local coordinate system.

The current `ComponentPlacementSpace` likely needs to become either:

- a richer target object with identity, or
- a string union plus separate `componentSubBoardIds`/`pieceSubBoardIds` maps

The richer target object is cleaner but more invasive because many maps are currently keyed by string union values. A pragmatic middle ground is:

```ts
type ComponentPlacementSpace = 'plane' | 'surface' | 'outer' | 'subBoard';

type PuzzleLayout = {
    ...
    componentSubBoardIds: Map<number, string>;
    pieceSubBoardIds: Map<number, string>;
};
```

Then `projectJigsawBoard` can add:

```ts
render: {
    surface: Map<number, ProjectedPiece>;
    outerPlaced: Map<number, ProjectedPiece>;
    unplaced: Map<number, ProjectedPiece>;
    subBoards: Map<string, Map<number, ProjectedPiece>>;
    all: Map<number, ProjectedPiece>;
}
```

`unplacedPieces` should treat sub-board pieces as placed so local trays do not duplicate them.

`cleanedLocalLayout` should continue to remove locally staged pieces once they have a shared position. If a sub-board is deleted later, there needs to be a deliberate rule for its pieces; for a first implementation, avoiding sub-board deletion is much simpler.

## Snapping And Clues

Snapping should probably work within a sub-board. That means `positionsForSnap` and `snapCandidates` need to be run against positions in the current drop target only.

Recommended first behavior:

- dragging over main plane/surface/outer space snaps only against pieces in that same main placement space plus local unplaced pieces
- dragging over sub-board `A` snaps only against pieces in sub-board `A`
- no cross-space snapping between a sub-board and the main board
- no cross-sub-board snapping

This matches the current placement-space separation and avoids surprising snaps to invisible/collapsed trays.

`jigsawCluePatch` currently considers plane or surface/outer spaces. It can ignore sub-boards in the first pass, or it can add sub-board spaces after the direct drag/drop behavior is stable. Ignoring sub-boards is lower risk, but it means the Clue button will not help with pieces inside sub-boards.

## UI Work

Likely shared controls:

- create sub-board button in the jigsaw header action area
- collapsed dock tabs at the viewport bottom
- inline rename control or small menu for each sub-board
- expanded panel top resize handle
- close/collapse button per expanded panel

Creation should dispatch an add patch under `subBoards`.

Rename should dispatch a replace patch for the name field. Concurrent renames can remain CRDT last-writer-wins, matching normal object field behavior.

Open/collapse should be local only:

- opening a sub-board adds its id to `openIds`
- if that makes three open boards, drop the oldest local open id
- collapsed-by-default means a newly learned remote sub-board appears as a collapsed tab

For layout:

- no open boards: only collapsed tabs, or no dock if there are no sub-boards
- one open board: one full-width panel
- two open boards: two equal columns
- panel height: local state clamped to a sensible min/max

## Styling Notes

Base styles should live near the existing jigsaw styles:

- `examples/react-crdt/src/style.css` for the normal jigsaw app
- `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css` only for shell-specific overrides if needed

The dock should use absolute positioning inside `.jigsawViewport`:

```css
.jigsawSubBoardDock {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 7600;
}
```

Keep it above pieces/minimap as needed, but below modal-like social/chat panels in the strangers shell.

## Testing And Verification

Unit tests in `jigsaw.test.ts`:

- validates old state shape without `subBoards`
- validates state with shared `subBoards`
- classifies `subBoardId` positions as sub-board placement
- derives connected component positions inside the same sub-board
- excludes sub-board pieces from `unplacedPieces`
- projects sub-board pieces into `render.subBoards`
- snaps pieces within the same sub-board
- does not snap between different sub-boards or between a sub-board and the main board

Component tests:

- renders shared sub-board tabs collapsed by default
- opening a third sub-board leaves only two open
- expanded panels split width when two are open
- resize handle updates only local height state
- rename dispatches a CRDT patch
- dropping a local unplaced piece into a sub-board dispatches a shared position with `subBoardId`

Regression checks:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers
cd examples/react-crdt && npm run build:jigsaw-strangers
```

Manual verification should cover both:

- normal jigsaw app route
- `jigsaw-strangers.html` multiplayer shell

## Open Questions

1. Should pieces inside a collapsed sub-board be hidden completely, or should collapsed tabs show a count/preview of contained pieces?
    - let's show a count next to the name
2. Should sub-board height be one local value shared by all expanded sub-boards, or a per-sub-board local value?
    - one local value
3. Should users be able to delete sub-boards in the first version? If yes, what happens to pieces currently inside the deleted sub-board?
    - yes. pieces assigned to a deleted sub-board are treated as unplaced
4. Should the Clue button consider pieces inside sub-boards, or should clues stay limited to main board placement spaces initially?
    - limited to main board
5. Should snapping be allowed between a piece dragged from a sub-board and a piece on the main board before the dragged piece is dropped onto the main board?
    - when you drop a piece from the sub-board to the main board, snapping should work, yes
6. Do existing saved jigsaw-strangers games need to survive the schema fingerprint change? If yes, this task also needs a persistence migration or compatibility path.
    - no, we can reject the old versions
7. Should sub-board ordering be shared, or is sorting by creation time/id sufficient?
    - sorting by creation time is fine
