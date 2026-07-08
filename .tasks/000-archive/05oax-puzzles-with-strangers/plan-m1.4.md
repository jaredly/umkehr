# Plan M1.4: Extract `JigsawBoard` And Render Real Private Games

## Goal

Replace the strangers app playing placeholder with the real interactive jigsaw board while preserving the existing demo `JigsawPanel` behavior.

This step should refactor the current monolithic `JigsawPanel` into:

- `JigsawBoard`: UI-free board viewport, pieces, minimap, drag/pan/zoom/snap behavior, and board rendering.
- `JigsawPanel`: the existing demo wrapper that renders title/actions and delegates board rendering to `JigsawBoard`.
- `JigsawStrangersPlaying`: the product wrapper that renders a thin header and uses `JigsawBoard` directly.

M1.4 is still local-only. It should use a no-op/local CRDT transport, persist local edits back to IndexedDB, and avoid PeerJS mesh work.

## Scope

In scope:

- Extract `JigsawBoard` from `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`.
- Keep existing generic jigsaw demo UI and behavior intact.
- Render real jigsaw gameplay in `JigsawStrangersPlaying`.
- Parent components own non-transient local board state, including preview visibility and reshuffle/local layout state.
- Add local no-op CRDT transport for private local play.
- Save local board edits back to the persisted private game session.
- Ensure restored saved games load artifacts before board render.
- Add tests for wrapper preservation, board rendering, and local edit persistence where feasible.

Out of scope:

- PeerJS mesh sync.
- Invite links becoming live.
- Snapshot/artifact exchange.
- Chat, cursors, or presence.
- Public lobby.
- Broad visual redesign beyond making the full-page board usable.

## Current Starting Point

M1.3 implemented:

- Real private game sessions.
- IndexedDB persistence for multiple games.
- Saved games list/resume.
- Playing placeholder that shows real session metadata.

Current `JigsawPanel` still owns everything:

- Demo header/actions.
- Preview visibility.
- Local unplaced-piece layout.
- Clue action.
- Download state action.
- Undo/redo.
- Board viewport and all interaction/rendering state.

Important current local state inside `JigsawPanel`:

- `showPreviewImage`
- `localLayout`
- `viewport`
- `torusViewport`
- `drag`
- `pan`
- `draggingMinimap`
- `snapPulse`
- `localMoveAnimationNonce`

Parent-owned requirement:

- Parent components should own persistent/external local board state such as preview visibility and local layout/reshuffle state.
- `JigsawBoard` may keep purely transient pointer/gesture state such as active drag/pan and snap pulse if exposing it would add complexity without product value.

## Target Component Shape

### `JigsawBoard`

Likely new file:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`

Suggested props:

```ts
export type JigsawBoardStats = {
    title: string;
    solvedConnections: number;
    totalConnections: number;
    hasClue: boolean;
};

export type JigsawBoardLocalLayout = {
    boardId: string;
    seed: number;
    positions: Map<number, Coord>;
};

export type JigsawBoardProps = {
    editor: AppEditorContext<JigsawState, 'type', JigsawEphemeralData>;
    readOnly?: boolean;
    showPreviewImage: boolean;
    localLayout: JigsawBoardLocalLayout | null;
    onLocalLayoutChange(next: JigsawBoardLocalLayout): void;
    clueRequestId?: number;
    onClueApplied?(): void;
    onStatsChange?(stats: JigsawBoardStats): void;
    className?: string;
};
```

This exact shape can change during implementation, but it should preserve these constraints:

- No header/action UI in `JigsawBoard`.
- Preview is controlled by the parent.
- Local layout is controlled by the parent.
- `JigsawBoard` can report stats to wrappers.
- `JigsawBoard` can respond to a parent-owned clue request without owning the clue button.
- `JigsawBoard` owns transient gesture state internally.

If passing a `Map` through props becomes awkward, use an opaque exported type and helper functions:

- `createInitialJigsawBoardLocalLayout(...)`
- `reshuffleJigsawBoardLocalLayout(...)`

Keep the representation local to the jigsaw module; the strangers app does not need to inspect piece positions.

### `JigsawPanel`

Keep the public behavior and props stable:

```ts
export function JigsawPanel({
    editor,
    actor,
    title,
    gridSlot,
    readOnly,
}: ...)
```

New responsibility:

- Own demo chrome state.
- Render the existing header/actions.
- Own `showPreviewImage`, local layout, and clue request state.
- Render `JigsawBoard`.
- Preserve existing buttons:
  - preview toggle
  - reshuffle
  - clue
  - download state
  - undo
  - redo

The existing generic jigsaw tests and visual behavior should not regress.

### `JigsawStrangersPlaying`

New responsibility:

- Load session artifacts.
- Wrap local game in `jigsawCrdtRuntime.Provider`.
- Use a local no-op/capture transport until mesh exists.
- Own product header state:
  - preview visibility
  - local layout/reshuffle state
  - clue request state if product header includes clue
- Render `JigsawBoard`.
- Save CRDT history changes to IndexedDB through `savePrivateJigsawGameSession`.

The copy invite button remains disabled/pending until PeerJS work lands.

## Step 1: Create A Local CRDT Transport

`jigsawCrdtRuntime.Provider` requires a `SyncedTransport`.

Add a local no-op/capture transport helper, likely in:

- `examples/react-crdt/src/apps/jigsaw-strangers/localTransport.ts`

Suggested behavior:

- Actor: stable enough for one runtime session, e.g. `local-${crypto.randomUUID().slice(0, 8)}`.
- `tick()` increments an HLC.
- `publish(updates)` does nothing for networking, but can call an optional callback.
- `subscribe()` returns a no-op unsubscribe.
- Ephemeral methods are no-op.

Use this to run the CRDT provider locally before mesh exists.

Option:

- Build `createLocalJigsawTransport(actor, onPublish?)` now.
- Later M1 mesh work can replace it with `usePeerJsMeshSync`.

## Step 2: Extract `JigsawBoard`

Refactor `JigsawPanel.tsx` carefully.

Recommended approach:

1. Copy the current board-rendering body into a new `JigsawBoard` component.
2. Remove the header/action JSX from `JigsawBoard`.
3. Convert `showPreviewImage` from internal state to a prop.
4. Convert `localLayout` and `setLocalLayout` from internal state to props/callbacks, or use a controlled helper hook owned by the wrapper.
5. Keep transient gesture state internal:
   - viewport
   - torus viewport
   - active drag
   - pan
   - minimap dragging
   - snap pulse
   - animation nonce
6. Report stats to parent:
   - board title
   - solved/total joins
   - `hasClue`
7. Support parent-triggered clue:
   - Parent increments `clueRequestId`.
   - Board observes the id, applies clue if possible, and calls `onClueApplied`.
8. Export any local layout helpers needed by parent wrappers.

Keep the first extraction as mechanical as possible. Avoid changing jigsaw geometry, snapping, drag behavior, minimap math, or rendering semantics.

## Step 3: Rebuild `JigsawPanel` As A Wrapper

After extraction, `JigsawPanel` should:

- Create and own controlled board state.
- Render the same `.jigsawPanel` and `.jigsawHeader` structure as before.
- Render `JigsawBoard` below the header.
- Keep `data-testid="jigsaw-panel"` for existing tests.
- Keep button labels and disabled behavior the same.
- Use board stats for:
  - `{board.title} · {solvedConnections}/{totalConnections} joins`
  - clue button disabled state.
- Trigger board clue via `clueRequestId`.
- Run undo/redo through `editor` as before.
- Run download state as before.

This wrapper is compatibility work. The product app should not use `JigsawPanel`.

## Step 4: Render Real Board In Strangers App

Update `JigsawStrangersPlaying` to use the real board.

Structure:

```tsx
<jigsawCrdtRuntime.Provider
    initial={session.history}
    transport={localTransport}
    save={saveUpdatedHistory}
>
    <JigsawStrangersGame ... />
</jigsawCrdtRuntime.Provider>
```

Inside the provider:

- Use `jigsawCrdtRuntime.useEditorContext()`.
- Render product header.
- Render `JigsawBoard`.

Header controls for M1.4:

- preview toggle
- reshuffle
- clue if straightforward
- home/saved-games action
- disabled copy invite

Do not add disconnect UI.

The board should fill the area below the header:

- `jigsawStrangersGameShell`: `height: 100dvh`, rows `auto minmax(0, 1fr)`.
- `JigsawBoard` should be able to fill the second row.
- Product CSS may need a product-mode class to override `.jigsawViewport` height from the demo CSS.

## Step 5: Save Local Edits

When the local CRDT provider saves a new history:

- Update an in-memory copy of the active session.
- Preserve metadata and artifacts.
- Set `updatedAt` to current time.
- Call `savePrivateJigsawGameSession(nextSession)`.

Implementation details:

- Avoid saving on every React render. Use the provider `save` callback.
- If saves can happen rapidly during dragging/snapping, consider a small debounce. Keep it simple unless tests/manual use show a problem.
- On save failure, show a compact error in the header or preserve an error state for later. Do not crash the board.

Acceptance for this step:

- Move/snap a piece.
- Refresh/resume.
- The persisted history should reflect the move.

## Step 6: Parent-Owned Local Board State

Add a small hook or helpers for board-local UI state.

Possible file:

- `examples/react-crdt/src/apps/jigsaw/useJigsawBoardLocalState.ts`

or keep it in `JigsawBoard.tsx` and export helpers.

State ownership:

- `JigsawPanel` owns its own preview/local layout/clue request state.
- `JigsawStrangersPlaying` owns its own preview/local layout/clue request state.
- `JigsawBoard` receives that state through props.

Reshuffle behavior:

- Parent calls a helper or updates local layout state.
- Board receives updated local layout and rerenders unplaced pieces.
- Board can request local layout cleanup when pieces become placed/snapped through `onLocalLayoutChange`.

This is the main architectural correction from the M1 feedback: product code should not hide buttons inside `JigsawPanel`; it should render the board directly.

## Step 7: Tests

Focused tests for extraction:

- Existing `JigsawPanel` still renders header/actions and board viewport.
- `JigsawPanel` preview toggle still toggles preview state.
- `JigsawPanel` still exposes undo/redo/download/clue controls.
- `JigsawBoard` renders without header/action buttons.
- `JigsawBoard` renders `data-testid="jigsaw-viewport"` or equivalent board viewport.

Strangers component tests:

- `JigsawStrangersPlaying` renders a real board viewport, not the placeholder.
- It does not render generic demo chrome:
  - no undo
  - no redo
  - no download state
  - no disconnect
  - no document manager
- Preview toggle is owned by the product header and affects board rendering.
- Reshuffle button is owned by the product header.
- Resumed session renders with `source: resumed`.

Persistence/edit tests, if feasible:

- Render a small private session.
- Dispatch a board edit through the editor or simulate enough interaction to change history.
- Assert `savePrivateJigsawGameSession` is called with updated history.

If pointer-based drag tests are too brittle, keep that as manual verification and test save callback with a small test-only child component inside the provider.

Existing tests to run:

- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- relevant private game/persistence tests.

## Step 8: Verification

Focused tests:

```bash
npm exec vitest -- run \
  examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
```

Dedicated build:

```bash
cd examples/react-crdt
npm run build:jigsaw-strangers
```

Manual browser checks:

- Open `http://127.0.0.1:5176/jigsaw-strangers.html`.
- Create a 9 or 12 piece private game.
- Confirm the real jigsaw board appears.
- Drag a piece.
- Toggle preview.
- Reshuffle unplaced pieces.
- Use clue if included in product header.
- Refresh/resume and confirm the board state persists.
- Create/resume a custom-image game and confirm the image artifact renders.
- Check mobile viewport width and verify the board/header do not overflow.

Also check the generic app:

- Open the normal demo jigsaw route.
- Confirm `JigsawPanel` still shows existing header/actions.
- Confirm drag, preview, reshuffle, clue, undo/redo still work.

## Acceptance Criteria

- `JigsawBoard` exists and has no header/action UI.
- `JigsawPanel` is a wrapper around `JigsawBoard` and preserves existing demo behavior.
- `JigsawStrangersPlaying` renders the real board using `JigsawBoard`.
- Product header owns preview/reshuffle/clue controls.
- Product playing screen does not show undo, redo, download state, document manager, host/client role picker, or disconnect controls.
- Local CRDT provider runs with a local no-op/capture transport.
- Local jigsaw edits are saved back to the private game record.
- Refresh/resume restores board state and artifacts.
- Focused tests and `build:jigsaw-strangers` pass.

## Risks And Notes

- `JigsawPanel.tsx` is large and stateful. Keep the extraction mechanical and avoid changing jigsaw algorithms.
- Parent-owned local layout is trickier than preview visibility because board interactions remove staged unplaced pieces after drops/snaps. Design that callback carefully.
- Existing demo behavior can regress if wrapper stats/actions are not wired correctly.
- The global jigsaw artifact store means saved/resumed artifacts must be loaded before rendering the board.
- Pointer-event drag tests may be brittle. Prefer unit/component coverage for structure and rely on manual checks for complex drag behavior if necessary.
- Saving every local edit to IndexedDB may need debouncing if it becomes noisy.

## Handoff To M1.5 / Mesh Work

After M1.4, private games should be locally playable and persisted. The remaining M1 work can focus on replacing the local transport with PeerJS mesh sync, invite activation, snapshot manifests, and artifact requests.
