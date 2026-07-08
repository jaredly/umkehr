# Plan M1.3: IndexedDB Private Game Persistence

## Goal

Persist private jigsaw games locally in IndexedDB and replace the saved-games placeholder with a real multi-game resume UI.

After this step, a user should be able to create multiple private games, refresh the page, open Saved Games, choose a saved game by `gameId`, restore its CRDT history and artifacts, and return to the playing placeholder with a fresh local session. This step still does not implement PeerJS mesh sync or real `JigsawBoard` rendering.

## Scope

In scope:

- IndexedDB database for private game metadata/history and artifact contents.
- Multiple saved private games keyed by `gameId`.
- Save created games from the M1.2 create flow.
- Saved-games list with empty, loading, error, and populated states.
- Resume saved game into `playing` route with `source: 'resumed'`.
- Restore/load saved artifacts into `jigsawArtifactStore` before rendering playing state.
- Delete saved games if implementation stays small enough; otherwise at least define the storage API for deletion.
- Tests for persistence API, saved-games UI, resume behavior, and stale/invalid record handling.

Out of scope:

- PeerJS mesh sync and invite links becoming live.
- Persisting joined remote games from snapshot/artifact manifests. The storage API should be ready for it, but real joined persistence lands with mesh/join work.
- Reconciliation between stored sessions and incoming remote snapshots.
- `JigsawBoard` extraction/rendering.
- Public lobby and catalog image storage.

## Current Starting Point

M1.2 added real in-memory private game sessions:

```ts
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

It also added:

- `createPrivateJigsawGameSession(...)`
- `ensurePrivateJigsawSessionArtifactsLoaded(session)`
- real create form controls
- playing placeholder that shows session details

M1.3 should preserve that runtime shape while adding persistence helpers around it.

## Storage Design

Use IndexedDB through the existing `idb` dependency in `examples/react-crdt/package.json`.

Recommended database:

- Name: `umkehr:jigsaw-strangers`
- Version: `1`

Recommended stores:

- `games`
  - Key path: `gameId`
  - Stores metadata and CRDT history.
- `artifacts`
  - Key path: compound-ish string such as `${gameId}:${artifactId}`
  - Stores serialized artifact contents by game.

IndexedDB cannot use a tuple key path as ergonomically across helpers, so a string key is fine.

Suggested persisted shapes:

```ts
type PersistedPrivateGameRecord = {
    kind: 'umkehr.react-crdt.jigsaw-strangers.private-game';
    version: 1;
    gameId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    schemaVersion: number;
    schemaFingerprintHash: string;
    settings: PrivateJigsawGameSession['settings'];
    history: CrdtLocalHistory<JigsawState>;
    artifactManifest: ArtifactManifestEntry[];
};

type PersistedPrivateGameArtifactRecord = {
    key: string;
    gameId: string;
    artifactId: string;
    artifact: SerializedArtifact;
};
```

The session stores `SerializedArtifact[]`; the game record should store only an artifact manifest so game-list reads do not load large image data. Full artifact contents live in `artifacts`.

## Public Persistence API

Add a persistence module, likely:

- `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`

Suggested API:

```ts
export type SavedPrivateJigsawGameSummary = {
    gameId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    settings: PrivateJigsawGameSession['settings'];
    artifactCount: number;
};

export async function savePrivateJigsawGameSession(
    session: PrivateJigsawGameSession,
): Promise<void>;

export async function listSavedPrivateJigsawGames(): Promise<SavedPrivateJigsawGameSummary[]>;

export async function loadPrivateJigsawGameSession(
    gameId: string,
): Promise<PrivateJigsawGameSession | null>;

export async function deletePrivateJigsawGame(gameId: string): Promise<void>;
```

Implementation requirements:

- Clone or otherwise ensure the stored `history` is serializable.
- Store artifact manifest in the game record.
- Store artifact contents in the artifact store.
- Sort summaries by `updatedAt` descending.
- Validate records on load:
  - `kind`
  - `version`
  - schema version
  - schema fingerprint hash
  - history shape enough to hydrate/use safely
  - manifest/artifact consistency
- If a saved game record is stale or invalid, return `null` for direct load and exclude it from summaries if feasible.
- On load, restore serialized artifact contents and call `loadSerializedArtifacts(jigsawArtifactStore, artifacts)` or use `ensurePrivateJigsawSessionArtifactsLoaded`.

Use the current app schema fingerprint hash. `schemaFingerprintHash(jigsawApp)` is already used elsewhere in the app codebase and should be reused.

## Step 1: Add Persistence Module

Create `privateGamePersistence.ts`.

Responsibilities:

- Open the IndexedDB database.
- Create `games` and `artifacts` stores on upgrade.
- Convert `PrivateJigsawGameSession` to persisted records.
- Convert persisted records back to runtime sessions.
- Validate schema identity before returning sessions.
- Provide list/load/save/delete helpers.

Keep database code isolated. UI components should not call `openDB` directly.

## Step 2: Save Created Games

Update the create flow in `JigsawStrangersCreate` or the parent route handler:

- After `createPrivateJigsawGameSession(...)` succeeds, call `savePrivateJigsawGameSession(session)`.
- Only route to `playing` after save succeeds.
- While saving, disable submit and show a concise status.
- If saving fails:
  - Show an error in the create screen.
  - Do not silently drop the session.
  - It is acceptable to offer a retry by submitting again.

M1.3 can keep this simple. There is no need for optimistic save unless the UI becomes awkward.

## Step 3: Implement Saved Games Screen

Replace `JigsawStrangersSavedGames` empty placeholder with a real async screen.

States:

- `loading`
- `empty`
- `ready`
- `error`

Ready state should show each saved game with:

- title
- game id, possibly shortened but accessible
- updated date/time
- piece count
- board type
- surface
- tabs state
- image name if present
- resume button
- delete button if deletion is in scope for this slice

Resume flow:

- Click Resume.
- Load full session by `gameId`.
- Load session artifacts into `jigsawArtifactStore`.
- Route to `playing` with `source: 'resumed'`.
- If load fails, show an error and leave the user on saved games.

Delete flow, if included:

- Delete game record and artifacts.
- Refresh the summaries.
- If deleting fails, show an error.

## Step 4: App Startup And Refresh Behavior

M1.1 starts on `home` when there is no invite URL. With saved games, there are two reasonable choices:

1. Keep startup on `home`, and make Saved Games visible from there.
2. If saved games exist, route directly to `saved-games`.

The M1 plan says "show saved games if there is no invite link." For this step, implement that if it does not make startup awkward:

- On initial no-invite load, check `listSavedPrivateJigsawGames()`.
- If at least one saved game exists, show `saved-games`.
- If none exist, show `home`.
- If the check fails, show `home` with a non-blocking error or route to an error state.

Because route initialization becomes async, avoid putting IndexedDB calls inside the pure `initialRouteFromUrl` helper. Instead:

- Keep `initialRouteFromUrl` pure for invite/error/home parsing.
- In `JigsawStrangersApp`, after initial route is `home`, run an effect that checks saved games and routes to `saved-games` if any exist.
- Make sure valid invite URLs still take precedence and do not trigger the saved-games redirect.

## Step 5: Keep Artifacts Stable

Persistence must not regenerate board/image artifacts while saving or loading.

Save path:

- Use `session.artifacts` directly.
- Derive manifest from `session.artifacts`.
- Do not call `initialArtifactsForApp`.
- Do not call `jigsawArtifactStore.createInitial`.

Load path:

- Load artifact records for the saved `gameId`.
- Validate every manifest entry has a corresponding artifact.
- Validate artifact ids/fingerprint hashes match.
- Load the serialized artifacts into `jigsawArtifactStore`.
- Return a session with full `artifacts`.

This matters for private uploaded images, where accidental artifact regeneration would replace the custom image with stock hue data.

## Step 6: Tests

Add unit tests for `privateGamePersistence.ts`.

Recommended tests:

- Saves and lists one created game.
- Saves multiple games and sorts by `updatedAt` descending.
- Loads a saved game with history and artifacts intact.
- Loads custom image artifact records intact.
- Delete removes game and associated artifacts.
- Rejects or ignores records with wrong `kind`.
- Rejects or ignores records with wrong schema fingerprint.
- Returns `null` when any manifest artifact is missing.
- Save does not regenerate artifacts.

Use fake-indexeddb only if it is already available. If not, check whether Vitest/jsdom environment has IndexedDB support. If neither is available, add a tiny IndexedDB adapter layer and unit-test pure record conversion separately, then cover real IndexedDB manually until a test dependency decision is made.

Add component tests for saved-games UI:

- Empty saved-games screen shows the empty state.
- Created game is saved after submit.
- Saved-games screen lists the created game.
- Resume routes to playing and shows `source: resumed`/resumed text.
- Delete removes a game from the list if delete is included.
- Startup with saved games and no invite routes to saved games.
- Startup with valid invite still routes to joining, even if saved games exist.

Test setup note:

- Tests should clear the IndexedDB database between cases.
- Use deterministic `gameId`/timestamps where possible.

## Step 7: Verification

Focused tests:

```bash
npm exec vitest -- run \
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
- Create a private game without an image.
- Return home/saved games and confirm the game appears.
- Refresh the page and confirm saved games are shown.
- Resume the saved game and confirm settings/artifact summary still match.
- Create a second private game and confirm both games are listed.
- Delete a game if delete is implemented.
- Create a private game with an uploaded image, refresh, resume, and confirm image name/artifact count survive.
- Open a valid invite URL and confirm it still routes to joining instead of saved games.

## Acceptance Criteria

- Created private games are saved to IndexedDB.
- Multiple games can be saved and listed by `gameId`.
- Saved games are sorted by most recently updated.
- Saved game summaries load without loading full artifact contents into the list view.
- Resuming a saved game restores CRDT history and serialized artifacts.
- Resuming loads artifacts into `jigsawArtifactStore` before playing state renders.
- Refresh with saved games and no invite shows saved games.
- Valid invite URLs still route to joining and take precedence over saved games.
- Invalid/stale saved records do not crash the app.
- Focused tests and `build:jigsaw-strangers` pass.

## Risks And Notes

- IndexedDB APIs are async, so the app shell needs loading states and effect cleanup to avoid setting route after unmount.
- Large image artifacts should not be loaded for the saved-games list. Keep list records manifest/metadata-only.
- Schema fingerprint validation is important because persisted CRDT metadata may become invalid after schema changes.
- The current session shape stores full artifacts in memory. The persisted shape should split metadata from artifact contents, but reconstruct the M1.2 session shape on load.
- Testing IndexedDB may require `fake-indexeddb` or an adapter if the current Vitest environment does not provide IndexedDB.

## Handoff To M1.4

After M1.3, the app can reliably create, save, list, and resume real private game sessions. M1.4 can focus on replacing the playing placeholder with the extracted `JigsawBoard` without solving persistence at the same time.
