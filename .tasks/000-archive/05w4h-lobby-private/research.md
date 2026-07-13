# Private Lobby Activity Research

## Summary

Private saved jigsaw games are currently always shown as inactive because the home screen only treats games returned by the public lobby as active. `JigsawStrangersHome` loads `publicLobbyClient().listGames(...)` and local saved games, builds active rows from the public lobby rows, and puts every saved game whose `gameId` is not in that public map into "Inactive saved games" (`examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersHome.tsx:28-63`).

There is no reliable browser-only way to know that a PeerJS peer is reachable without either:

1. using a server-side presence signal, or
2. attempting a real PeerJS/WebRTC data connection.

Chosen direction: use short-lived PeerJS probe connections to saved known peers. This keeps private games serverless and tests the strongest available signal: whether this browser can currently open a WebRTC data channel to at least one peer that knows the game.

## Current Behavior

- Home loads public games from the lobby and saved games from IndexedDB in parallel.
- `activeRows` is exactly `publicGames.map(...)`.
- `inactiveRows` is `savedGames.filter((game) => !publicByGameId.has(game.gameId))`.
- The active row UI shows the public lobby's `activePeerCount`; inactive private rows have no active count field.
- Private mesh metadata already stores useful bootstrap hints in IndexedDB:
  - `localActor`
  - `lastLocalPeerId`
  - up to 10 `knownPeers`
  - each known peer's `peerId`, optional `actor`, `lastSeenAt`, and optional `lastConnectedAt`
  - optional public lobby admission token for public games
- Private resume already uses saved known peers as bootstrap peers, excluding the previous local peer id (`privateJigsawBootstrapPeers(...)` in `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx:838-844`).

## What PeerJS Can Tell Us

PeerJS has two separate signals:

- Signaling-server registration: a peer id is currently connected to PeerServer.
- WebRTC reachability: a data channel actually opens between this browser and that peer.

The PeerJS client API verifies the second case by calling `peer.connect(id)` and listening for `open` or `error`. The official Peer API says `peer.connect` returns a data connection and callers should listen for `error`; `peer-unavailable` means the target peer does not exist. The DataConnection API says `open` fires when the connection is established and ready to use.

PeerServer has an `allow_discovery` option that allows clients to list peer IDs, but it is off by default and only answers "is this id registered with the signaling server?" It does not prove the target is in a specific game, does not prove a WebRTC data channel will work through NAT/TURN, and would expose global peer IDs if enabled.

Relevant docs:

- https://peerjs.com/client/api/peer
- https://peerjs.com/client/api/data-connection
- https://peerjs.com/server/getting-started

## Existing Public Presence Model

The public lobby already solves a close version of this problem by using server-side heartbeats:

- Playing public clients call `publicLobbyClient().upsertPeer(...)` every 25 seconds and when the document becomes visible (`examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx:317-340`).
- The lobby's default peer heartbeat TTL is 60 seconds (`examples/peer-mesh-lobby/src/config.ts:24-28`).
- `listGames` computes `activePeerCount` from rows whose `last_seen_at` is inside the TTL and hides peerless games (`examples/peer-mesh-lobby/src/store.bun.ts:127-145`).
- Bootstrap peers and counts use the same recent-peer cutoff (`examples/peer-mesh-lobby/src/store.bun.ts:313-339`).

This remains useful contrast for interpreting counts: public games count recent server heartbeats, while the selected private approach will count peers reachable through short-lived WebRTC probes.

## Options

### Option A: Private Presence In The Lobby Service

Add private presence endpoints to `examples/peer-mesh-lobby` that are not globally listed:

- Playing private clients heartbeat `{gameId, peerId, actor, token}` while the board is open.
- Home asks for counts for its locally saved private `gameId`s.
- The server returns `{gameId, activePeerCount}` or `{gameId, activeUserCount}` for only those requested game ids.
- Optionally return recent bootstrap peers for saved games, but counts-only is safer from a privacy perspective.

This requires adding a private-game admission secret. Existing public games use lobby-issued admission tokens; private games currently have no equivalent. A private session could get a `privatePresenceToken` at creation, persist it locally, and include it in invite URLs or exchange it through the mesh so invited peers can heartbeat. Existing saved private games would show "unknown" or "inactive" until someone resumes and creates/upgrades presence.

Pros:

- No PeerJS connection is needed from the home screen.
- Reuses current public-lobby architecture, TTLs, rate limiting, CORS, and tests.
- Count semantics are explicit and stable: recent participant heartbeats.
- Can count distinct actors instead of transient peer IDs if we want "users" rather than "peers".

Cons:

- Requires a server call for private games.
- Requires a private admission/token design.
- Presence is approximate. It cannot guarantee a future WebRTC connection will succeed.
- Existing private sessions need a migration/fallback story.

### Option B: Short-Lived PeerJS Probe Connections

The home screen could load `PrivateJigsawMeshMetadata`, create a PeerJS peer, and try to connect to each saved known peer. A peer that fires `open` counts as reachable; close it immediately afterward.

This still establishes a real PeerJS data connection. In the current mesh hook, a normal connection participates in mesh handshake: on open it sends `hello`, `sync-state`, and `members`, and valid incoming messages can trigger sync behavior (`examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts:713-727`). A safe probe would need a distinct connection label/metadata and explicit ignore/close handling in the mesh hook.

Selected design:

1. Add a dedicated probe protocol that is separate from the CRDT mesh protocol.
2. The home screen creates one temporary `Peer` and probes candidates for saved private games.
3. Active playing peers recognize probe connections by label/metadata, send a small presence response, and close the connection.
4. Probe connections must never enter `trackConnection`, `knownPeers`, social presence, CRDT sync, snapshot transfer, artifact transfer, or member rebroadcast.
5. Home merges successful probe responses into active counts for saved private games.

Probe connection shape:

```ts
const PRIVATE_GAME_PROBE_LABEL = 'jigsaw-strangers-private-presence-probe';

type PrivateGameProbeMetadata = {
    kind: 'jigsaw-strangers-private-presence-probe';
    version: 1;
    gameId: string;
    requesterActor?: string;
};

type PrivateGameProbeResponse = {
    kind: 'jigsaw-strangers-private-presence';
    version: 1;
    gameId: string;
    peerId: string;
    actor: string;
    openPeers: Array<{peerId: string; actor?: string}>;
};
```

Responder behavior in `usePeerJsMeshSync`:

- In `peer.on('connection', ...)`, check `conn.label` and `conn.metadata` before calling `trackConnection`.
- If the connection is a probe for this hook's `docId`, wait for `open`, send `PrivateGameProbeResponse`, then close shortly after send.
- If the connection is a probe for a different `docId` or malformed metadata, close it without side effects.
- `openPeers` should be derived from current open mesh connections plus their known actors. The response also includes the responder's own `peerId` and `actor`.
- The responder should not add the requester to connection lists, known peers, or social state.

Probe caller behavior on home:

- Add a helper such as `probePrivateJigsawGameActivity(metadata, options)`.
- Build candidates from `metadata.knownPeers`, excluding `metadata.lastLocalPeerId`, deduping by peer id, and sorting by `lastConnectedAt ?? lastSeenAt` descending.
- Probe only a bounded number of candidates per game. The current persisted list is already capped at 10, which is a reasonable default for the first implementation.
- Use a short timeout per candidate, for example 3-5 seconds. Treat timeout, `peer-unavailable`, connection close without a valid response, and malformed response as not reachable.
- Destroy the temporary probe `Peer` after all candidates finish or the React effect is cancelled.
- If multiple probes return responses, union by peer id and, when actor is present, by actor.
- Count active peers as the union of all responder peers plus their reported `openPeers`. Count active users as distinct actors when actors are present.
- A response from one peer can report other active mesh peers, so counts are not limited to only peers this browser had persisted locally.

Home UI behavior:

- Initial saved-game load can show private rows as "Checking..." while probes run.
- If a private game has at least one successful response, show it with active saved games and display the active count.
- If no candidates exist, keep the game inactive with no probe attempt.
- If candidates exist but all probes fail, keep the game inactive; optionally show "No reachable peers" in a status/detail field.
- If PeerJS signaling itself fails, keep the saved list usable and show a non-blocking private activity error, not a fatal home-screen error.
- The existing Refresh action should rerun public lobby loading and private probes, or there should be a separate "Refresh private activity" if we want to avoid unexpected PeerJS traffic.

Pros:

- Does not require new server presence storage.
- Tests the strongest signal: this browser can establish a data channel to that peer now.
- Can discover a larger active count than the persisted candidate list when a reachable responder reports its current open peers.
- Preserves private-game non-discoverability outside people who already have saved peer metadata for that game.

Cons:

- It violates the desired "without establishing a full connection" constraint.
- It can be slow and noisy for every saved game on home.
- It can wake or perturb active peers unless the mesh hook handles probe labels.
- It only sees peers in this browser's saved known-peer list, which is bounded to 10 and may be stale.
- It cannot count active peers unknown to this browser unless at least one known reachable peer answers with its current open mesh peers.

Implementation steps:

1. Add probe protocol constants, candidate selection, timeout handling, and response validation.
2. Teach `usePeerJsMeshSync` to answer and ignore probe connections before normal mesh tracking.
3. Add a home-level hook that loads mesh metadata for saved private games and probes candidates with cancellation.
4. Extend home row models so active rows can represent either public lobby games or reachable private saved games.
5. Add row UI for private active counts while preserving resume/delete actions.
6. Add unit tests for candidate selection, response validation, and active-count unioning.
7. Add component tests for home states: no candidates, checking, active private game, failed probes, and PeerJS probe setup error.
8. Add a PeerJS E2E case: two browsers join a private game, one returns home, the other remains playing, and the home screen shows a reachable private count before resume.

Open design choices for Option B:

- Should "Active" show peers or users? The probe response can support both, but the current public lobby UI says peers.
- Should a single reachable responder's view be trusted as the active count, or should we only count direct probe successes plus responder-reported open peers with actors?
- Should probing start automatically on home load, or only when the user clicks Refresh?
- What timeout is acceptable for mobile and bad networks?
- Should failed probe attempts update `knownPeers` recency or leave persisted metadata untouched?
- Should successful probe responses update `knownPeers` with reported open peers, or only actual gameplay connections should alter bootstrap metadata?

### Option C: PeerServer Discovery

Enable PeerServer discovery and query whether saved peer IDs are registered.

Pros:

- Lightweight compared with WebRTC.
- Could identify whether a saved peer id is currently connected to PeerServer.

Cons:

- Not enabled today in the local/test PeerServer command (`examples/react-crdt/tests/helpers/peer.ts:17-20`).
- Discovers global peer ids, not game-scoped participants.
- Does not verify WebRTC reachability.
- Peer IDs are transient; the app already stores `lastLocalPeerId` because a browser can come back with a fresh id.
- Weak privacy model for private games.

I would not use this for private-game activity.

## Recommendation

Implement Option B with an explicit probe-only DataConnection label and metadata. Do not reuse the existing mesh message parser for probes, and do not let probe connections become mesh connections.

The first version should keep the current 10 known-peer cap and use responder-reported open peers to improve the active count. If undercounting becomes visible in larger private games, raise the cap after adding a per-home concurrency limit.

## Known Peer Cap

`MAX_KNOWN_PEERS` is currently 10 in `meshPersistence.ts`. The original private mesh plan only says to "keep the list bounded, e.g. most recent 10 peers"; there is no deeper documented protocol reason.

The practical reasons for the cap are:

- It keeps the saved IndexedDB record small and predictable.
- It bounds resume fanout, since resumed games try saved peers as bootstrap targets.
- It bounds the new probe fanout, which matters even more on the home screen.
- It roughly matches the existing public lobby's default `maxPlayers` of 10.

So 10 is a pragmatic default, not a hard invariant. For probes, keeping a cap is important, but the exact value can be tuned. If private games are expected to exceed 10 active players, the response's `openPeers` union should carry the count beyond the direct persisted candidates.

## Open Questions

- Should private probe results update saved known peers, or should saved metadata only reflect real gameplay mesh connections?
    - no
- Should the home screen auto-probe on load, or only probe on explicit Refresh?
    - auto-probe on load for peers whose online status is stale (older than 1 minute)
- Should active private rows show direct reachable peers, responder-reported active peers, active users, or both?
    - total known active peers
- Should completed private games be probed and shown active if players are still online?
    - no
- Should deleting a local private save cancel in-flight probes and leave remote peers untouched?
    - yes
- How should the home screen label saved private games when PeerJS signaling is unavailable: inactive, unknown, or not checked?
    - unknown
- Should counts include the current browser if it is only on the home screen, or only browsers currently inside the board?
    - no
- If a private game has multiple tabs for one actor, should probe count unioning collapse them to one active user or expose both user and peer counts?
    - count peer ids
