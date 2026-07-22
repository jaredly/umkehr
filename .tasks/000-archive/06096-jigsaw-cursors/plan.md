# Plan: last-moved-piece jigsaw cursors

## Decisions From Research

- Cursors should publish only after a piece move completes, not during hover or drag.
- The marker can use whichever moved-piece anchor is easiest; do not persist extra move/cursor data in the jigsaw document.
- Cursor visibility should end when the existing stale timeout fires, when the player moves another piece, or when they disconnect, whichever comes first.
- Sub-board moves should show cursors. If the receiving player has the sub-board closed, render the marker over that sub-board pill.
- Double-tap jumps into sub-boards count as moves.

## Phase 1: Replace Pointer-Move Cursor Emission

- Remove the chatty board pointer path from the Jigsaw Strangers flow:
  - Stop passing `social.sendCursor` as `JigsawBoard.onBoardPointerMove` in `JigsawStrangersPlaying.tsx`.
  - Remove or deprecate `onBoardPointerMove`/`JigsawBoardPointerEvent` if no other caller uses it.
- Add a new drop-completed callback to `JigsawBoard`, for example `onPieceMoved(event)`.
- Shape the event around a final marker position, not live pointer state:
  - Main board/surface coordinates for normal drops.
  - Sub-board local coordinates plus sub-board id for sub-board drops.
  - Viewport coordinates only if still useful for fallback placement.
- In `finishDrag`, invoke the callback only after a move dispatches patches.
- Use the existing authority position from the drop flow as the marker anchor unless a nearby existing helper makes the grabbed piece position equally simple.

## Phase 2: Include Sub-Board Targeting In Ephemeral Cursor Data

- Keep cursor state ephemeral through the existing social message path; do not add persistent CRDT state.
- Update `JigsawSocialCursorMessage` to represent a final moved-piece marker instead of a live pointer cursor.
- Preserve existing fields where practical, but add optional sub-board targeting if needed:
  - `subBoardId?: string`
  - `boardX`/`boardY` remain the marker coordinate; for sub-board moves they can be sub-board-local coordinates.
  - `dragging` can be removed or left as `false` for compatibility, depending on the smaller code change.
- Update `parseJigsawSocialMessage` validation and protocol tests for the adjusted cursor payload.
- Keep the current one-cursor-per-actor behavior in `applySocialMessage`, so a new move naturally replaces that player’s prior marker.
- Keep `socialCursorStaleAfterMs = 15_000` and existing disconnect cleanup.

## Phase 3: Render Markers From Final Move Position

- Update `JigsawStrangersCursors` to render final move markers rather than pointer cursors.
- Extend the `JigsawBoard` overlay context with helpers for sub-board marker placement:
  - Main board: existing `boardToViewport`.
  - Open sub-board: convert sub-board local coordinates through the sub-board surface viewport.
  - Closed sub-board: place the marker over the corresponding sub-board pill.
- Use existing sub-board refs/layout helpers where possible:
  - `subBoardSurfaceRefs` for open panels.
  - `subBoardPillRefs` for closed pills.
  - Existing displayed rect helpers if direct refs are awkward during render.
- Clamp marker labels to the viewport as today so labels do not overflow.
- Verify the marker still excludes the local actor.

## Phase 4: Cover Double-Tap Jump Moves

- In `jumpPieceToNearestSubBoard`, call the new move callback after the `positionPatch` dispatch succeeds.
- Use the target sub-board id and placement already computed for the jump.
- Treat open and collapsed jump targets the same at the protocol level; rendering decides whether the receiver sees a panel marker or pill marker based on their local UI state.

## Phase 5: Tests

- Update `socialProtocol.test.ts` for the cursor payload changes, including optional `subBoardId` validation if added.
- Keep or adjust `socialState.test.ts` so stale cursors and disconnect cleanup still pass with the new payload.
- Add or update focused React tests around `JigsawBoard`/`JigsawStrangersGame`:
  - Moving the pointer over the board does not publish a cursor.
  - Dropping a piece publishes one cursor marker.
  - Double-tap jump publishes one cursor marker.
  - A sub-board move publishes enough target data to render against a sub-board.
- Update `tests/peerjs/jigsaw-strangers-invite.spec.ts`:
  - Replace `movePointerOverBoard(replacementGuestPage)` with an actual piece move.
  - Keep the assertion that the host sees `.jigsawStrangersCursor`, but now after the piece move.
- If practical, add an e2e or component assertion for closed sub-board behavior: receiver closes the sub-board, sender moves/jumps a piece into it, receiver sees the marker over the pill.

## Phase 6: Verification

- Run targeted unit tests:
  - `npm exec vitest -- src/apps/jigsaw-strangers/socialProtocol.test.ts src/apps/jigsaw-strangers/socialState.test.ts`
  - Any new or changed Jigsaw board/component tests.
- Run the affected peer e2e test:
  - `npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-invite.spec.ts`
- Manually sanity-check a private Jigsaw Strangers game if the e2e is flaky:
  - Plain pointer movement does not show a remote marker.
  - Dropping a piece shows a marker over the final moved piece.
  - Moving a second piece replaces the prior marker for that player.
  - Waiting 15 seconds clears the marker.
  - Disconnecting clears the marker.
  - Sub-board closed/open rendering behaves as specified.
