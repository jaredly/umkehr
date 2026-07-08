# Plan M1.2: Private Game Initialization

## Goal

Replace the M1.1 create placeholder with real private jigsaw game initialization.

After this step, the `jigsaw-strangers` app should be able to collect private-game settings, process an optional uploaded image, create a real CRDT history and jigsaw artifact set, and enter a local playing state backed by that session. It does not need to persist the session, render the final `JigsawBoard`, or connect to peers yet.

## Scope

In scope:

- Extract reusable jigsaw initialization helpers from the existing jigsaw app.
- Replace disabled create controls with working controlled inputs.
- Support board generation type, surface, tabs, piece count, and optional image upload.
- Process uploaded private images with the same resize/compression behavior as the current jigsaw document initializer.
- Create real initial CRDT history and serialized jigsaw artifacts.
- Load created artifacts into `jigsawArtifactStore` before entering playing state.
- Carry a real in-memory private game session through the route state.
- Add tests for validation, image-state behavior where practical, and create-flow session construction.

Out of scope:

- IndexedDB persistence and saved-games resume. That is M1.3.
- `JigsawBoard` extraction and real board rendering. That is M1.4.
- PeerJS mesh sync and invite activation. That is later M1 work.
- Public catalog images and attribution.
- M1.5 chat/cursors/presence.

## Current Starting Point

M1.1 added:

- Dedicated `jigsaw-strangers` Vite entry.
- Route shell with `home`, `create-private`, `saved-games`, `joining`, `playing`, and `error`.
- Invite URL helpers and tests.
- Placeholder create screen.
- Placeholder playing screen.

The current create screen has disabled controls and routes to a placeholder `playing` state with only a generated `gameId`. M1.2 should replace that with real initialization data while still rendering a placeholder board area.

## Design Decisions

- Keep the route state small enough to reason about, but allow the active `playing` route to carry an in-memory session object for now.
- Do not write to IndexedDB in this step. Use memory only.
- Do not use `PeerJsApp` or generic document manager code.
- Reuse existing jigsaw validation and artifact creation paths rather than duplicating generation logic.
- Prefer extracting reusable helper functions from `JigsawApp.tsx` over importing UI-specific internals from it.

## Files To Update

Likely existing files:

- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/types.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/routes.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`

Likely new files:

- `examples/react-crdt/src/apps/jigsaw-strangers/privateGame.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts`
- optional: `examples/react-crdt/src/apps/jigsaw/jigsawImageProcessing.ts`

## Step 1: Extract Jigsaw Image Processing Helpers

The current upload flow lives inside `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`.

Extract reusable helpers so both the generic jigsaw document initializer and the strangers app can use the same behavior:

- `maxJigsawUploadBytes`
- `processJigsawImageFile(file, surface)`
- `errorMessage(error)`
- any supporting helpers such as:
  - image loading
  - resizing
  - canvas encoding
  - Mobius orientation/image-size logic if currently needed outside artifacts

Recommended location:

- `examples/react-crdt/src/apps/jigsaw/jigsawImageProcessing.ts`

Keep behavior identical unless tests reveal an existing bug:

- Reject input files larger than 20 MB.
- Rescale longest edge to the existing processed max edge.
- Prefer WebP.
- Fall back to JPEG.
- Preserve `originalName`.
- Return a `JigsawImageArtifact`.

Update `JigsawApp.tsx` to import the helper rather than owning that logic directly.

## Step 2: Define Private Game Types

Add types for the strangers app.

Suggested shape:

```ts
export type PrivateJigsawGameSettings = {
    pieceCount: JigsawPieceCount;
    type: JigsawGenerationType;
    surface: JigsawSurface;
    tabs: boolean;
    image?: JigsawImageArtifact;
};

export type PrivateJigsawGameSession = {
    gameId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    settings: Omit<PrivateJigsawGameSettings, 'image'> & {
        imageName?: string;
    };
    history: CrdtLocalHistory<JigsawState>;
    artifacts: SerializedArtifact[];
};
```

Update `JigsawStrangersRoute` so `playing` can carry a session:

```ts
| {kind: 'playing'; session: PrivateJigsawGameSession; source: 'created' | 'resumed' | 'joined'}
```

For M1.2, only `source: 'created'` needs to be produced by the app. Keep the union ready for later steps.

## Step 3: Create Private Game Builder

Add a helper that turns validated settings into a session.

Suggested API:

```ts
export function createPrivateJigsawGameSession(
    input: PrivateJigsawGameSettings,
    options?: {gameId?: string; now?: string},
): PrivateJigsawGameSession;
```

Behavior:

- Validate settings with the same rules as `jigsawApp.documentInit.validate`.
- Generate `gameId` with `crypto.randomUUID()` unless supplied.
- Use `createInitialCrdtHistory(jigsawApp, initParams)` for history.
- Use `initialArtifactsForApp(jigsawApp, initParams)` or `jigsawApp.documentInit.initialArtifacts` for artifacts.
- Load serialized artifacts into `jigsawArtifactStore` before the session is rendered.
- Set `createdAt` and `updatedAt`.
- Derive a useful title/display label from settings and image name.
- Return a serializable in-memory session. Persistence-specific shape can be refined in M1.3.

Important artifact note:

- The artifact store is module-global. Session creation should produce artifacts and load them deliberately.
- Do not call `jigsawArtifactStore.createInitial()` accidentally after creating a custom game, because that can reset the board/image.

## Step 4: Replace Placeholder Create Form

Update `JigsawStrangersCreate` to be a real controlled form.

Controls:

- Piece count select: 9, 12, 30, 60, 120, 600, 1000.
- Board generation type select: rectangular, Voronoi, hat monotile.
- Surface select: plane, torus, Mobius.
- Tabs checkbox.
- Image file input.

Rules:

- If board type is `hat`, force surface to `plane` and disable incompatible surfaces.
- If image processing is in progress, disable submit and controls that should not change mid-processing.
- On file selection:
  - If no file, clear image.
  - If too large, show an error.
  - Otherwise process image asynchronously.
  - Store processed `JigsawImageArtifact` in local form state.
- On submit:
  - Validate current settings.
  - Create a `PrivateJigsawGameSession`.
  - Route to `playing` with that session.

Do not add persistence here. That comes in M1.3.

## Step 5: Update Playing Placeholder To Use Session

Update `JigsawStrangersPlaying` to accept a real session.

For M1.2, still render a placeholder board area, but it should show real data:

- Game title.
- Game id.
- Piece count.
- Board type.
- Surface.
- Tabs state.
- Artifact count or artifact manifest summary.
- Image name if present.

Keep copy invite disabled or marked pending until PeerJS work exists.

Before rendering any jigsaw-dependent preview later, ensure the session's artifacts are loaded into `jigsawArtifactStore`. In M1.2 this can happen during session creation and again defensively when entering playing if needed.

## Step 6: Update Routes And Tests

Update route tests from M1.1:

- The create flow now needs to submit a real form instead of just clicking a placeholder button.
- Use a no-image default case for the basic component test.
- Assert that the playing placeholder shows the selected piece count/board settings.

Add unit tests for `privateGame.ts`:

- Creates a session with default/no-image settings.
- Uses supplied `gameId` and `now` in tests for deterministic output.
- Produces CRDT history whose state matches initial jigsaw state.
- Produces serialized board artifacts.
- Rejects invalid settings, including hat + non-plane surface.
- Does not regenerate/reset artifacts when serializing the created session.

Image upload tests:

- At minimum, test too-large-file validation if it can be done without browser canvas mocks.
- Full canvas/image processing can be left to existing coverage or a smaller helper test if the repo already has a pattern for image mocks.

## Step 7: Verification

Run focused tests:

```bash
npm exec vitest -- run \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
```

Run the dedicated build:

```bash
cd examples/react-crdt
npm run build:jigsaw-strangers
```

Manual browser check:

- Open `http://127.0.0.1:5176/jigsaw-strangers.html` if the dev server from M1.1 is still running, or restart it.
- Create a private game without an image.
- Confirm the playing placeholder shows real session/settings details.
- Try each board type, including hat forcing plane.
- Try selecting a small image and confirm the UI reaches "image ready" before submit.
- Try a file larger than the configured max if convenient and confirm the error state.

## Acceptance Criteria

- Create-private screen has working controls for all supported jigsaw settings.
- Submitting the form creates a real `PrivateJigsawGameSession`.
- Created session includes real CRDT history and serialized jigsaw artifacts.
- Custom uploaded image processing is shared with the existing jigsaw document initializer.
- Hat boards cannot be created with torus or Mobius surfaces.
- Playing placeholder displays real game/session settings, not a fake placeholder id only.
- No IndexedDB, PeerJS, or real board rendering is introduced in this step.
- Focused tests and `build:jigsaw-strangers` pass.

## Risks And Notes

- Canvas/image processing is harder to test in jsdom. Keep pure validation and session creation well-tested, and avoid over-mocking browser image APIs unless necessary.
- The existing jigsaw artifact store is global mutable state. Tests should reset/load artifacts deliberately to avoid order-dependent failures.
- Extracting helpers from `JigsawApp.tsx` may affect the existing generic jigsaw document initializer. Run existing jigsaw tests if extraction touches behavior.
- `initialArtifactsForApp` may load/create artifacts as a side effect. Be explicit about when that is acceptable.

## Handoff To M1.3

After M1.2, M1.3 can persist `PrivateJigsawGameSession` records and artifact contents in IndexedDB. The session shape from this step should be close to the persistence shape, but it can be split into game metadata, history, and artifact records during M1.3.
