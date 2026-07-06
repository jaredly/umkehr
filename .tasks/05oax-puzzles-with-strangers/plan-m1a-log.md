# Plan M1a Implementation Log

## 2026-07-06

- Started from `plan-m1a.md`.
- Existing worktree note: there were already modified jigsaw-strangers, PeerJS mesh, CRDT, richtext, and block-richtext files before this work. This implementation avoids reverting or cleaning unrelated changes.
- Phase 1 in progress: add product-local social message protocol/state/persistence and enable jigsaw ephemeral messages for the social wrapper payload.
- Added `socialTypes.ts`, `socialProtocol.ts`, `socialState.ts`, and `socialPersistence.ts`.
- Updated the jigsaw synced context to accept bounded `jigsaw-strangers:social` ephemeral payloads. This is intentionally a generic wrapper validator; stricter social payload validation lives in the product layer.
- Added unit tests for social protocol parsing/wrapping and social reducer behavior.
- Issue found by tests: name truncation could leave a trailing space. Fixed `sanitizeSocialName` to trim after truncation.
- Build issue: joined-game rendering reused `JigsawStrangersGame` but did not pass the local mesh actor required for social identity. Fixed the joined path to pass `init.metadata.localActor`.
- Build issue: `socialProtocol` runtime base validation did not narrow `id`, `actor`, and `sentAt` for TypeScript. Converted it to an explicit type guard.
- Added a narrow `JigsawBoard` overlay/pointer seam for social cursors: `onBoardPointerMove` emits board and viewport coordinates, and `overlay` renders inside the board viewport without intercepting pointer events.
- Added `JigsawStrangersSocial.tsx` with the social hook, presence popover, chat drawer, and remote cursor overlay.
- Wired social behavior into created/resumed and joined private games using the existing synced editor ephemeral API. No mesh protocol change was needed because `usePeerJsMeshSync` already forwards ephemeral messages.
- Added compact social styling to `jigsawStrangers.css`, including mobile fixed-position chat/presence overlays and pointer-events-disabled cursor overlays.
- Added component tests for chat send and local presence name editing.
- Verification:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/socialProtocol.test.ts examples/react-crdt/src/apps/jigsaw-strangers/socialState.test.ts examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/meshSession.test.ts examples/react-crdt/src/apps/jigsaw-strangers/meshPersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.test.ts` passed: 11 files, 67 tests.
  - `cd examples/react-crdt && npm run build:jigsaw-strangers` passed.
- Remaining verification gap: no real multi-browser PeerJS manual check was run in this pass. The automated tests cover reducer/protocol/UI behavior but not live WebRTC social delivery between browsers.
- Known warning: Vite still reports the existing large chunk warning for the jigsaw-strangers bundle.
- Follow-up bug: one-way cursor/presence delivery can happen when the sender's clock is behind the receiver's clock. Social ephemeral messages used sender-clock `expiresAt`, and the receiver's ephemeral store filters expired messages before the product reducer sees them. Removed sender-clock `expiresAt` from social messages and age incoming social records from the receiver `receivedAt` timestamp instead.
- Follow-up same-computer bug: opening an invite for a game that already exists in the same browser profile can reuse the creator's persisted `localActor`, causing social messages to be classified as self by the receiver. The invite join path now detects when the invite peer id matches the stored `lastLocalPeerId` and hard-fails with an explicit self-invite error before creating a mesh hook. Earlier local actor forking was removed because this state should be treated as invalid, not recovered silently.
- Verification after follow-up fixes:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx examples/react-crdt/src/apps/jigsaw-strangers/socialProtocol.test.ts examples/react-crdt/src/apps/jigsaw-strangers/socialState.test.ts` passed: 4 files, 26 tests.
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx` passed after the hard-fail revision: 2 files, 20 tests.
  - `cd examples/react-crdt && npm run build:jigsaw-strangers` passed with the existing Vite large chunk warning.
