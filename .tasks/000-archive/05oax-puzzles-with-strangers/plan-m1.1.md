# Plan M1.1: Product Entry And Shell

## Goal

Create the dedicated "Puzzles With Strangers" frontend entry and shell for M1.

This step should establish the app surface and navigation states without implementing the full private-game persistence, `JigsawBoard` refactor, or mesh sync internals yet. It should make later work land in the right place instead of inside the generic demo app.

## Scope

In scope:

- Dedicated Vite config, HTML file, and React main file.
- Initial `apps/jigsaw-strangers` folder and component structure.
- Top-level `JigsawStrangersApp` state machine.
- Invite URL parse/build helpers.
- Placeholder screens for home, create, saved games, joining, playing, and error.
- Basic full-page shell CSS.
- Minimal smoke tests for URL helpers and state routing.

Out of scope:

- Actual game creation and jigsaw artifact generation.
- IndexedDB persistence implementation.
- `JigsawBoard` extraction from `JigsawPanel`.
- PeerJS mesh transport.
- Real snapshot/artifact exchange.
- Public lobby.
- M1.5 social features.

## Files To Add

Recommended new files:

- `examples/react-crdt/vite.jigsaw-strangers.config.ts`
- `examples/react-crdt/jigsaw-strangers.html`
- `examples/react-crdt/src/jigsaw-strangers-main.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/routes.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/types.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersHome.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersSavedGames.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersError.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`

CSS can either go into `examples/react-crdt/src/style.css` under a clear `jigsawStrangers` prefix, or into a new app-specific CSS file imported by `jigsaw-strangers-main.tsx`. Prefer a new CSS file if the app starts to need more than a few shell rules.

## Step 1: Add Dedicated Vite Entry

Follow the existing Wordsearch PeerJS entry pattern.

Add `vite.jigsaw-strangers.config.ts`:

- Use `defineConfig`.
- Include `UnpluginTypia()`.
- Dedupe `react` and `react-dom`.
- Set a dedicated build output directory, likely `dist-jigsaw-strangers`.
- Set Rollup input to `jigsaw-strangers.html`.

Add `jigsaw-strangers.html`:

- Use a normal `#root`.
- Set viewport meta.
- Set title to `Puzzles With Strangers`.
- Load `/src/jigsaw-strangers-main.tsx`.

Add `src/jigsaw-strangers-main.tsx`:

- Create the React root.
- Render `<JigsawStrangersApp />`.
- Import shared React demo CSS and any app-specific CSS.

## Step 2: Define App State Types

Create explicit route/state types before building screens. Keep them small and serializable.

Suggested shape:

```ts
export type JigsawStrangersRoute =
    | {kind: 'home'}
    | {kind: 'create-private'}
    | {kind: 'saved-games'}
    | {kind: 'joining'; gameId: string; peerId: string}
    | {kind: 'playing'; gameId: string; source: 'created' | 'resumed' | 'joined'}
    | {kind: 'error'; message: string; recoverTo?: 'home' | 'saved-games'};
```

This is not the long-term game-session model. It is only the shell route state. Later steps can add richer session objects for persisted games and active mesh sync.

## Step 3: Parse Initial Route From URL

Implement `initialRouteFromLocation(location: Location | URL)` or a pure helper that accepts a URL/string.

Rules:

- If both `game` and `peer` are present and non-empty, return `joining`.
- If exactly one of `game` or `peer` is present, return `error` with a recoverable invalid-invite message.
- If neither is present, return `home`.
- Trim whitespace from values.
- Do not validate PeerJS reachability in M1.1.

Keep parsing pure and testable. Avoid reading `window.location` inside the parser.

## Step 4: Add Invite URL Helpers

Implement helpers in `inviteUrl.ts`.

Suggested API:

```ts
export type InviteParams = {
    gameId: string;
    peerId: string;
};

export function parseInviteUrl(url: string | URL): InviteParams | null;

export function createInviteUrl(baseUrl: string | URL, params: InviteParams): string;
```

Rules:

- Preserve the current pathname, so the helper works for `jigsaw-strangers.html` and future deployment paths.
- Set `game` and `peer` query params.
- Remove unrelated demo app params if they exist, such as `app`, `mode`, and `doc`.
- Preserve unrelated non-demo params only if doing so is clearly harmless. Simpler is acceptable: construct the URL with only `game` and `peer`.
- Never include image/artifact data in invite URLs.

Tests should cover:

- Round trip with `game` and `peer`.
- Missing `game`.
- Missing `peer`.
- Empty strings.
- Existing unrelated query params.
- `jigsaw-strangers.html` path.

## Step 5: Build Placeholder Screens

Implement placeholder screens with real navigation, not final game logic.

Home screen:

- Primary actions:
  - Create private game.
  - Saved games.
- Public join/list controls are not part of M1.1.
- Keep the design app-like and compact, not a marketing landing page.

Create screen:

- For now, show disabled or placeholder controls for board generation type, tabs, surface, piece count, and image.
- Include a clear "Start private game" action that can route to a placeholder `playing` state with a temporary generated `gameId`.
- Actual validation, upload processing, and artifact creation come in M1 step 2.

Saved games screen:

- Show an empty state and a back/home action.
- Include a placeholder list structure so IndexedDB work can fill it in later.
- Do not implement fake persistence.

Joining screen:

- Display the `gameId` and peer id being contacted.
- Show "waiting for peer" or similar placeholder status.
- Include a cancel/back action.
- Do not open PeerJS yet in M1.1 unless doing so is needed for smoke testing.

Playing screen:

- Show the thin product header shape and a placeholder board area.
- Include placeholder invite/status controls.
- Do not render `JigsawPanel` yet unless the UI refactor has already happened.

Error screen:

- Display a concise error message.
- Offer recovery to home or saved games.

## Step 6: Add Shell Styling

Add minimal CSS for the product shell:

- Root shell fills `100dvh`.
- Use grid rows: header/toolbar area if applicable plus `minmax(0, 1fr)`.
- Ensure placeholder board area cannot overflow the viewport.
- On narrow screens, actions should stack or wrap without horizontal scrolling.
- Use a distinct class prefix, for example:
  - `.jigsawStrangersShell`
  - `.jigsawStrangersHome`
  - `.jigsawStrangersHeader`
  - `.jigsawStrangersBoardPlaceholder`

Do not spend M1.1 polishing the final visual design. The goal is stable structure and responsive constraints.

## Step 7: Navigation Behavior

Inside `JigsawStrangersApp`:

- Initialize route from the current URL.
- Use local React state for route transitions.
- When creating a placeholder game, generate a `crypto.randomUUID()` game id.
- Do not mutate browser history for every internal placeholder transition unless it is useful.
- For invite route parsing, the initial URL should be enough for M1.1.

Possible component API:

```ts
function JigsawStrangersApp() {
    const [route, setRoute] = useState(() => initialRouteFromUrl(window.location.href));
    return <JigsawStrangersRouteView route={route} setRoute={setRoute} />;
}
```

Keep route transitions explicit so later persistence and mesh work can slot in without rewriting the shell.

## Step 8: Tests

Add unit tests for URL helpers:

- `parseInviteUrl`.
- `createInviteUrl`.
- `initialRouteFromUrl`.

Add component tests for shell routing:

- No invite URL renders home.
- Valid invite URL renders joining state with game and peer id visible.
- Missing peer or missing game renders error.
- Home can navigate to create.
- Home can navigate to saved games.
- Create placeholder can navigate to playing.
- Error recovery returns home.

Avoid tests that depend on real PeerJS, IndexedDB, or jigsaw rendering in M1.1.

## Acceptance Criteria

- `npm`/Vite can run or build the dedicated `jigsaw-strangers` entry.
- Loading the dedicated entry with no query params shows the home screen.
- Loading with `?game=<id>&peer=<peer>` shows the joining screen.
- Loading with an invalid invite query shows an error with a recovery action.
- Create, saved games, joining, playing, and error states all have placeholder UI and navigation paths.
- Invite URL helpers are covered by unit tests.
- Shell routing is covered by component tests.
- No generic demo top bar, document manager, host/client role picker, or disconnect controls are present in the new app shell.

## Handoff To Later M1 Steps

After this step:

- M1.2 can replace the create placeholder with real jigsaw initialization.
- M1.3 can wire saved games to IndexedDB.
- M1.4 can replace the board placeholder with `JigsawBoard`.
- M1.5/M1 mesh work can replace the joining placeholder with real PeerJS behavior.

The important outcome is that later work has a dedicated product entry and route skeleton to attach to.
