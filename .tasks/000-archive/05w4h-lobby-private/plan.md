# Private Game Activity Probe Plan

## Decisions

- Use short-lived PeerJS data connections to probe saved known peers for private games.
- Count peer IDs, not actors/users.
- Show total known active peers from successful probe responders plus their reported open peers.
- Do not persist probe results back into `PrivateJigsawMeshMetadata`.
- Auto-probe on home load when a private game's cached online status is missing or older than 1 minute.
- Skip completed private games.
- If PeerJS signaling is unavailable, label private activity as unknown and keep the saved game usable.
- Delete cancels in-flight probes for that local saved game and does not notify remote peers.
- Do not count the current browser when it is only sitting on the home screen.

## Phase 1: Probe Protocol And Helpers

Create a small probe module, preferably under `examples/react-crdt/src/lib/peerjs/` so the generic mesh hook can use it without importing from `apps/jigsaw-strangers`.

Define:

- Probe label, request kind, response kind, protocol version.
- Request metadata:
  - `kind`
  - `version`
  - `docId`
  - optional requester actor
- Response payload:
  - `kind`
  - `version`
  - `docId`
  - responder `peerId`
  - responder `actor`
  - `openPeers: Array<{peerId: string; actor?: string}>`
- Runtime validators for request metadata and response data.
- Candidate selection helper:
  - take `PrivateJigsawMeshMetadata`
  - exclude `lastLocalPeerId`
  - dedupe peer IDs
  - include peer IDs even when actor is missing
  - sort by `lastConnectedAt ?? lastSeenAt` descending
  - cap at the current persisted known-peer limit
- Response merge helper:
  - union responder peer IDs and reported `openPeers`
  - ignore the temporary requester peer ID
  - ignore malformed or wrong-game responses
  - return `activePeerCount` and the peer ID set

Use constants for:

- stale status age: `60_000`
- per-connection probe timeout: start with `4_000`
- global probe connection concurrency: start with a conservative small number, e.g. `4`

## Phase 2: Mesh Hook Probe Responder

Update `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts`.

In `peer.on('connection', ...)`, inspect the connection before normal mesh tracking:

- If `conn.label` and `conn.metadata` are a valid presence probe for this hook's `docId`, handle it as a probe.
- If it is a probe for another `docId` or malformed metadata, close it without side effects.
- Only call `trackConnection(conn, false)` for normal mesh connections.

Probe response behavior:

- Wait for the probe connection's `open` event.
- Read the local peer ID from `localPeerIdStore`.
- Build `openPeers` from current open mesh connections, including known actors when available.
- Send the response once.
- Close the probe connection shortly after sending.

Probe responder must not:

- add the requester to `connectionsRef`
- add the requester to `knownPeersRef`
- publish connection state
- send `hello`, `sync-state`, `members`, snapshots, artifacts, updates, or ephemeral messages
- change social presence
- change persisted mesh metadata

Add focused tests around this boundary. The important assertion is that a probe connection is answered and closed without becoming a mesh connection.

## Phase 3: Home Probe Orchestration

Add app-level probe orchestration for saved private games, likely in a new module such as:

`examples/react-crdt/src/apps/jigsaw-strangers/privateGameActivityProbe.ts`

Responsibilities:

- Maintain a small in-memory activity cache by `gameId`:
  - `checkedAt`
  - `status: 'checking' | 'active' | 'inactive' | 'unknown'`
  - optional `activePeerCount`
  - optional error message for diagnostics
- Expose a test reset hook for this cache.
- Given saved games, probe only private, non-completed games whose cache is missing or stale.
- Load `PrivateJigsawMeshMetadata` for each candidate game.
- Skip games with no probe candidates and mark them inactive/not checked without opening PeerJS.
- Use one temporary PeerJS peer for a probe batch where practical.
- Respect cancellation through `AbortController` or an equivalent cancel token.
- Destroy the temporary PeerJS peer when the batch completes, errors, or is cancelled.

Failure handling:

- Per-peer timeout or `peer-unavailable`: just mark that candidate unreachable.
- All candidates unreachable: mark the game inactive.
- PeerJS signaling/server setup failure: mark affected games unknown.
- Component unmount: cancel all in-flight probes and avoid state updates.
- Local delete: cancel probes for that game, clear cache entry, then delete local persistence.

Do not update `knownPeers`, `lastSeenAt`, `lastConnectedAt`, or saved sessions from probe responses.

## Phase 4: Home UI Integration

Update `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersHome.tsx`.

Data model:

- Keep public active rows as they are.
- Add private active rows from probe results where `activePeerCount > 0`.
- Exclude active private rows from inactive saved rows.
- Keep completed private games in inactive saved games and do not probe them.
- Keep unknown private games in saved games with a visible "Unknown" status.

UI behavior:

- On initial home load, show saved private games with "Checking..." while stale probes run.
- For active private rows, show:
  - title from saved game
  - visibility/status as private saved game
  - game ID
  - active peer count
  - updated time
  - artifacts count
  - resume/delete actions
- For inactive private rows, keep current resume/delete behavior.
- For unknown private rows, keep resume/delete behavior and show status as unknown.
- The current home browser must not contribute to the active count.
- The Refresh control should force public lobby refresh and private activity refresh, even if cache is fresh.

Keep the wording aligned with current public rows. Since the selected count is peer IDs, use "Active" or "Peers" consistently rather than "users".

## Phase 5: Tests

Unit tests:

- Probe metadata validation accepts only the current version/kinds.
- Probe response validation rejects wrong doc/game IDs and malformed peer lists.
- Candidate selection:
  - excludes `lastLocalPeerId`
  - dedupes peer IDs
  - sorts by `lastConnectedAt ?? lastSeenAt`
  - preserves actorless peer IDs for probing
  - respects the cap
- Response merge:
  - unions responder peer IDs and reported open peer IDs
  - counts peer IDs, not actors
  - does not include the requester/home peer ID

Mesh hook tests:

- Valid probe connection gets a response and close.
- Probe connection is not added to connection state or known peers.
- Probe for another `docId` closes without response.
- Normal mesh connection still follows the existing handshake.

Component tests in `JigsawStrangersApp.test.tsx`:

- Saved private game with no known peers remains inactive and is not probed.
- Saved completed private game is not probed.
- Stale saved private game shows checking, then active count from probe response.
- Failed probes leave the row inactive.
- PeerJS signaling failure shows unknown rather than failing the whole home screen.
- Deleting a saved game cancels in-flight probes and removes the row.
- Fresh cached activity under 1 minute is not auto-probed again.
- Refresh forces a new probe even when cached activity is fresh.

E2E tests:

- Extend private invite coverage:
  - create private game
  - join from a second browser
  - return one browser to home while the other stays playing
  - confirm the saved private game appears active with the expected peer count before resume
- Add a regression check that the playing browser does not show an extra peer or mesh connection due only to the home probe.

## Phase 6: Verification

Run focused checks first:

```bash
npm exec vitest -- run src/apps/jigsaw-strangers/meshPersistence.test.ts src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx src/lib/peerjs/usePeerJsMeshSync.test.ts
```

Then run the PeerJS E2E subset:

```bash
npm run test:e2e:peerjs
```

If the probe helper is added under `src/lib/peerjs`, include any new helper test file in the focused Vitest command.

## Risks

- Probe traffic can become noisy if a user has many saved games. Keep both candidate count and global concurrency bounded.
- WebRTC setup can be slow on bad networks. The UI should remain responsive and cancellable.
- A probe response is only as fresh as the responder's current mesh view. It is better than stale local metadata, but not a guaranteed complete count.
- The mesh hook boundary is delicate. Probe connections must be handled before the normal handshake path.
- Tests that mock `usePeerJsMeshSync` or PeerJS may need small test helpers to avoid brittle event simulation.
