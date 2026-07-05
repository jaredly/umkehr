# Plan M1.6 Implementation Log

- Started from current M1.5 join flow. Existing `JigsawStrangersJoining` already keeps the same mesh hook instance alive into `JigsawStrangersGame`, loads saved session and mesh metadata in parallel, and passes saved artifacts into the mesh hook.
- Found a join artifact edge case: saved local sessions can contain extra or stale artifacts. `validateArtifactsForManifest` requires an exact artifact set, so the mesh hook could reject locally available matching artifacts when extras were present.
- Implemented `matchingArtifactsForManifest` and updated the mesh hook to select the exact manifest-matching artifacts before snapshot readiness. Artifact requests still go only to the snapshot supplier, and returned artifacts are validated against the requested manifest before being merged.
- Hardened joined-session construction. It preserves saved title/createdAt, uses the remote snapshot document, stores validated artifact contents, and derives fallback title from artifacts.
- Removed board generation settings from `PrivateJigsawGameSession` and from new persisted private-game records. Older records that still contain `settings` continue to validate because the field is ignored on load.
- Removed the earlier title-parsing workaround for recovering board generation settings; the session no longer needs that data.
- Added focused unit coverage for session construction and saved-artifact manifest selection.
- Updated join UI state translation to expose explicit product stages: loading local data, connecting/opening peer, waiting for snapshot, requesting artifacts, loading puzzle, playing, and error. Snapshot/session construction errors now render the recovery UI instead of escaping the component.
- Persisted join mesh metadata after local peer open and as known peer connection state changes. The invite peer remains the bootstrap peer; the current local peer id is not stored as a bootstrap target.
- Verification:
  - `npm exec vitest -- run src/apps/jigsaw-strangers/meshSession.test.ts src/lib/peerjs/meshProtocol.test.ts` passed.
  - `npm exec vitest -- run src/apps/jigsaw-strangers/meshSession.test.ts src/apps/jigsaw-strangers/privateGame.test.ts src/apps/jigsaw-strangers/privateGamePersistence.test.ts src/lib/peerjs/meshProtocol.test.ts` passed.
  - `npm exec vitest -- run src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx src/apps/jigsaw-strangers/privateGamePersistence.test.ts src/apps/jigsaw-strangers/privateGame.test.ts` had the two non-React persistence/private-game files pass, but `JigsawStrangersApp.test.tsx` failed before exercising this change with `Invalid hook call` / React dispatcher `useState` null. This appears to be an existing test-environment React instance mismatch; the same run produced the error on the first render of `JigsawStrangersApp`.
  - `npm run build:jigsaw-strangers` passed TypeScript and production build. It emitted the existing Vite chunk-size warning.
