# Plan M1a: In-Game Social Layer

## Naming Note

`research.md` names this milestone `M1a`: chat, cursors, and player presence.

Some existing M1 planning notes used `M1.5` for the PeerJS mesh implementation. That mesh work is now the foundation for M1a, not the same milestone. This plan uses `M1a` for the social layer requested in `research.md`.

## Goal

Add a lightweight in-game social layer to private Puzzles With Strangers games:

- Player identity and presence in the game header.
- Live pointer/cursor indicators on the puzzle board.
- In-game chat scoped to the connected peer group.
- Ephemeral transport for fast social updates without polluting puzzle CRDT history.
- Minimal local persistence for the current player's profile and recent local chat view state.

The implementation should build on the current full-mesh PeerJS sync instead of adding a server or storing social data in puzzle state.

## Scope

In scope:

- Local player profile: display name and stable color.
- Presence list using mesh peer membership plus recent heartbeat/activity.
- Header presence summary and compact player list.
- Remote cursor rendering over the jigsaw board viewport.
- Chat panel/drawer with send/receive, timestamps, sender labels, and unread indicator.
- Ephemeral message typing, validation, throttling, and dedupe for social events.
- Tests for social message validation, presence derivation, cursor coordinate mapping, chat reducer behavior, and key UI states.

Out of scope:

- Public lobby or application server.
- Durable chat history across all peers.
- Moderation, reporting, blocking, accounts, or auth.
- Voice/video.
- Persistent global user identity.
- Cross-session recovery of remote chat messages after every peer leaves.
- Rich reactions, typing indicators, emoji picker, or slash commands.

## Current Starting Point

Relevant current files:

- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/meshPersistence.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/types.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts`
- `examples/react-crdt/src/lib/peerjs/meshProtocol.ts`

Important baseline:

- Private games already use `usePeerJsMeshSync`.
- The mesh protocol already has an `ephemeral` message kind.
- The playing screen already has header status, invite state, connection count, and the real `JigsawBoard`.
- Mesh connection state knows peer ids and actors, but not friendly names or social status.
- Puzzle edits are CRDT-backed; social events should remain ephemeral unless a narrow persistence case is explicitly called out below.

## Data Model

Add product-level social types under `apps/jigsaw-strangers`.

Suggested files:

- `socialTypes.ts`
- `socialProtocol.ts`
- `socialState.ts`
- `socialPersistence.ts`
- `JigsawStrangersChat.tsx`
- `JigsawStrangersPresence.tsx`
- `JigsawStrangersCursors.tsx`

Suggested social message shape:

```ts
export type JigsawSocialMessage =
    | {
          kind: 'profile';
          id: string;
          actor: string;
          sentAt: string;
          name: string;
          color: string;
      }
    | {
          kind: 'presence';
          id: string;
          actor: string;
          sentAt: string;
          status: 'active' | 'idle';
      }
    | {
          kind: 'cursor';
          id: string;
          actor: string;
          sentAt: string;
          boardX: number;
          boardY: number;
          viewportX: number;
          viewportY: number;
          dragging: boolean;
      }
    | {
          kind: 'chat';
          id: string;
          actor: string;
          sentAt: string;
          text: string;
      };
```

Rules:

- `id` is unique per event and used for dedupe.
- `actor` must match the sending mesh actor where that can be checked.
- `sentAt` is an ISO timestamp for display and stale-message filtering, not authority.
- `name` is trimmed and length-limited.
- `color` must be selected from a fixed palette or validated CSS-safe token.
- `chat.text` is plain text only, trimmed, length-limited, and rendered as text.
- `cursor` coordinates use board-space coordinates for stable placement and viewport coordinates only as a fallback during layout transitions.

## Step 1: Social Protocol Helpers

Add `socialProtocol.ts` with pure helpers:

- `createSocialEventId(actor): string`
- `parseJigsawSocialMessage(input): JigsawSocialMessage | null`
- `serializeSocialMessage(message): EphemeralMessage<JigsawSocialMessage>`
- `parseSocialEphemeralMessages(messages): JigsawSocialMessage[]`
- `isFreshSocialMessage(message, now): boolean`

Validation requirements:

- Reject unknown kinds.
- Reject empty ids, actors, or timestamps.
- Reject messages that exceed size limits.
- Reject chat text over the chosen limit, likely 500 characters.
- Reject profile names over the chosen limit, likely 24 characters.
- Reject non-finite cursor coordinates.
- Deduplicate by message id before applying.

Do not change generic `meshProtocol.ts` unless the current `ephemeral` validation cannot carry these payloads safely. Keep product-specific social validation in the jigsaw-strangers app layer.

## Step 2: Local Player Profile

Add `socialPersistence.ts` for local-only profile persistence.

Store:

- `actor`
- `name`
- `color`
- `updatedAt`

Behavior:

- Generate a default name like `Player 1234` from the local actor or peer id.
- Assign a stable color from a restrained palette.
- Persist profile in local storage or IndexedDB. Local storage is acceptable because this is small and not game-critical.
- Allow editing the display name from the presence/chat UI.
- Broadcast a `profile` event when the mesh becomes ready, when a peer connects, and after local edits.

Do not persist remote profiles as durable identity. It is fine to keep the latest remote profile in memory and optionally cache it with mesh metadata for nicer refresh behavior.

## Step 3: Presence State

Add `socialState.ts` with a reducer or small store that derives social state from mesh state plus social events.

Track:

- Local profile.
- Remote profiles by actor.
- Last seen timestamp by actor.
- Status by actor: `active`, `idle`, `offline`.
- Open connection peer ids from `mesh.connectionsStore`.
- Recent chat messages.
- Unread chat count.
- Latest cursor by actor.

Presence rules:

- A peer is active after a recent `presence`, `cursor`, or `chat` event.
- A peer becomes idle after no activity for a short window, likely 60 seconds.
- A peer becomes offline when the mesh connection closes or no activity is seen for a longer window, likely 2 to 5 minutes.
- Local presence heartbeats should be infrequent, likely every 20 to 30 seconds, and only while the page is visible.
- Use `document.visibilityState` to send idle/active transitions.

Keep this state outside the CRDT document. It should not affect puzzle undo/history or saved game data.

## Step 4: Wire Ephemeral Send And Receive

Expose social ephemeral handling from `JigsawStrangersPlaying`.

Implementation options:

- If `usePeerJsMeshSync` already exposes an ephemeral send/subscribe surface, use it directly.
- If it only accepts ephemeral through `SyncedTransport`, add a narrow product-friendly method such as `mesh.broadcastEphemeral(messages)` and a store/subscription for received ephemeral messages.

Requirements:

- Broadcast local profile when the mesh is ready.
- Broadcast presence heartbeat while playing.
- Broadcast cursor messages from the board pointer move path with throttling.
- Broadcast chat events on send.
- Apply received social messages to `socialState`.
- Dedupe received messages by id to avoid rebroadcast loops.

Throttle cursor updates to a reasonable rate, likely 20 to 30 per second while moving and lower when idle. Do not send cursor updates for every React render.

## Step 5: Cursor Coordinates And Rendering

Add a cursor overlay that sits inside the jigsaw board viewport.

Preferred approach:

- Extend `JigsawBoard` with optional social overlay hooks rather than forking board rendering.
- Add a callback prop for pointer movement in board coordinates.
- Add a render prop or overlay prop for absolute-positioned viewport overlays.

Suggested `JigsawBoard` additions:

```ts
onBoardPointerMove?(event: {
    boardX: number;
    boardY: number;
    viewportX: number;
    viewportY: number;
    dragging: boolean;
}): void;
overlay?: React.ReactNode;
```

Cursor rendering:

- Render only remote actors.
- Hide cursors for stale/offline actors.
- Show a small pointer marker plus display name.
- Use the player's color.
- Clamp labels inside the viewport so text does not overflow.
- Do not let cursor overlays intercept pointer events.
- Keep the overlay cheap; cursor updates should not rerender all puzzle pieces.

Board coordinate correctness matters because pan and zoom are central to this UI. Add tests for the pure coordinate transform if one exists; otherwise extract a helper and test it.

## Step 6: Presence UI

Add a compact presence control to the existing header.

Behavior:

- Show local player name/color.
- Show connected/active count.
- Open a small popover or drawer listing players.
- Let the local player edit display name.
- Show status per player: active, idle, offline/reconnecting.
- Keep mobile header height under control; the list can open as a bottom sheet on small screens.

Avoid adding a wide sidebar by default. The puzzle board should remain the main surface.

## Step 7: Chat UI

Add chat as a collapsible panel/drawer, not a permanent desktop sidebar unless the viewport is wide enough.

Behavior:

- Header button opens chat.
- Button shows unread count when closed.
- Chat panel shows recent messages with sender name/color and local timestamp.
- Input sends on Enter and supports multiline with Shift+Enter only if the UI remains compact.
- Escape closes the panel when focus is inside chat.
- New messages from remote peers increment unread count when the panel is closed.
- Sending a local message immediately appends it locally, then broadcasts.
- Messages are plain text and rendered safely.

Retention:

- Keep recent chat in memory for the current page session.
- Optionally save local chat UI state, such as open/closed and draft text.
- Do not advertise durable chat history in M1a.

## Step 8: Styling And Mobile Behavior

Update `jigsawStrangers.css`.

Requirements:

- Social controls should fit in the existing thin header.
- Chat drawer should not cover essential board controls on mobile when closed.
- Cursor labels must not overlap the header or escape the board viewport.
- Presence popover and chat drawer must be keyboard reachable.
- Touch interactions on the board must remain usable while chat/presence are closed.
- Open overlays should have obvious close controls and sensible focus management.

Use the existing app style. This is an operational game UI, not a landing page.

## Step 9: Tests

Unit tests:

- `socialProtocol.test.ts`
  - accepts valid profile, presence, cursor, and chat messages
  - rejects oversized chat/profile payloads
  - rejects unsafe/invalid colors
  - rejects non-finite cursor coordinates
  - dedupes message ids
- `socialState.test.ts`
  - applies local and remote profiles
  - derives active/idle/offline states
  - increments and clears unread count
  - ignores duplicate chat messages
  - drops stale cursors
- Coordinate helper tests for board-to-viewport and viewport-to-board mapping if helpers are extracted.

Component tests:

- `JigsawStrangersPlaying.test.tsx`
  - renders presence control with local profile
  - copy invite and existing header controls still work
  - chat opens, sends a message, and clears the input
  - incoming chat increments unread count while closed
  - remote cursor appears and expires
  - product UI still omits undo/redo/download/document/disconnect controls

Transport tests:

- Add focused `usePeerJsMeshSync` tests only if the social broadcast/subscription API is added there.
- Do not use the real PeerJS signaling server in unit tests.

## Step 10: Verification

Run focused tests:

```bash
npm exec vitest -- run \
  examples/react-crdt/src/apps/jigsaw-strangers/socialProtocol.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/socialState.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx \
  examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.test.ts
```

Run the existing M1 focused suite after wiring social behavior:

```bash
npm exec vitest -- run \
  examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/meshSession.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/meshPersistence.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx \
  examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx \
  examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts \
  examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.test.ts
```

Run production build:

```bash
cd examples/react-crdt
npm run build:jigsaw-strangers
```

Manual browser checks:

- Browser A creates a private game and sets a display name.
- Browser B joins from A's invite and sets a different name.
- A and B see each other in presence.
- Moving the pointer over the board shows remote cursor movement.
- Cursor labels remain aligned while panning and zooming.
- A sends chat; B sees it.
- B sends chat while A's chat drawer is closed; A sees unread count.
- One browser goes idle or hidden; the other sees idle status.
- One browser disconnects; the other sees offline/reconnecting state.
- Mobile viewport: board drag/pan still works, chat opens/closes, presence list fits.

## Acceptance Criteria

- Private multiplayer games show who is present without requiring a server.
- Each player has a visible name and stable color.
- Remote cursors appear on the board, track pan/zoom correctly, and expire when stale.
- Chat works across connected mesh peers and is safe plain text.
- Social messages use ephemeral mesh traffic and do not mutate jigsaw CRDT state.
- The header remains compact and mobile-friendly.
- Existing M1 create, resume, invite, join, and puzzle movement flows still pass.

