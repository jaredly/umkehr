# Implementation Log: jigsaw cursor throttling

## 2026-07-14

- Started implementation from `plan.md`.
- Reviewed the existing flow:
  - `JigsawStrangersPlaying` currently passes `social.sendCursor` into `JigsawBoard.onBoardPointerMove`.
  - `JigsawBoard.updateDrag` emits pointer cursor messages on every board pointer move.
  - Existing peer e2e coverage proves cursor presence by moving the pointer, so that test must change to a real piece move.
- Implemented the production cursor flow:
  - Replaced `JigsawBoard.onBoardPointerMove` with `onPieceMoved`.
  - Removed pointer-move cursor emission from `JigsawBoard.updateDrag`.
  - Emit a move marker after normal drop dispatch and after double-tap/meta jump dispatch.
  - Added `subBoardToViewport` to the board overlay context so remote markers can render over open sub-board surfaces or closed pills.
  - Added optional `subBoardId` to the ephemeral cursor message.
- Decision/workaround:
  - Kept the existing `dragging` field in cursor messages and now send it as `false` for compatibility/minimal churn.
  - Used the final authority-piece drop coordinate as the marker anchor. This avoids storing extra piece metadata and follows the task answer that either moved-piece anchor is acceptable.
- Updated tests:
  - Added `JigsawStrangersPlaying` unit coverage proving pointer movement does not publish cursor messages, while completed board/sub-board moves do.
  - Updated social protocol coverage for optional `subBoardId`.
  - Updated the affected PeerJS invite test to drag a real piece instead of moving the pointer.
- Verification:
  - Passed `npm exec vitest -- src/apps/jigsaw-strangers/socialProtocol.test.ts src/apps/jigsaw-strangers/socialState.test.ts src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx`.
  - `npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-invite.spec.ts` ran the whole `tests/peerjs` suite because the script already includes `tests/peerjs`. The changed `jigsaw-strangers-invite` tests passed, but unrelated `peerjs-sync.spec.ts` tests failed:
    - Todo sync missed the queued todo item.
    - Jigsaw document creation timed out waiting for `120 pieces`.
    - Vite also logged missing built `packages/block-editor/dist` assets during those unrelated tests.
  - Passed the focused command `npm exec playwright -- test -c playwright.config.ts tests/peerjs/jigsaw-strangers-invite.spec.ts`.
  - Passed `npm run build`.
