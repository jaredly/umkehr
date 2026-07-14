# Research: jigsaw presence cursors

## Task

The current Jigsaw Strangers presence cursor is too chatty. Change the behavior so a player's cursor shows only over the last piece that player moved.

## Current Behavior

- `JigsawStrangersGame` wires `social.sendCursor` directly into `JigsawBoard` as `onBoardPointerMove` (`examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx:719`).
- `JigsawBoard` exposes `onBoardPointerMove` with raw board/viewport coordinates and a `dragging` boolean (`examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:195`, `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:203`).
- Every board pointer move calls `emitBoardPointerMove(event, Boolean(drag))` before drag/pan handling (`examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:1033`). This means plain hover/move events publish cursor messages, not just piece movement.
- `emitBoardPointerMove` converts the pointer to main-board coordinates and publishes those coordinates (`examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:2200`).
- `useJigsawStrangersSocialLayer.sendCursor` throttles cursor sends to one message every 50 ms, but still sends continuously while the pointer moves (`examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersSocial.tsx:206`).
- Cursor messages currently contain `boardX`, `boardY`, `viewportX`, `viewportY`, and `dragging`, but no piece id or placement target (`examples/react-crdt/src/apps/jigsaw-strangers/socialTypes.ts:27`).
- Remote cursors render from `cursor.boardX`/`cursor.boardY` via `boardToViewport` (`examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersSocial.tsx:370`). The overlay does not currently render from a piece id.

## Relevant Drag/Move Flow

- Piece drag starts in `JigsawBoard.startDrag`, storing `originPiece`, the component, anchor, start target, pointer offset, and per-piece offsets.
- Drag finish computes final projected positions and the dropped pieces (`draggedPositions`, `draggedPieces`) (`examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:1095`).
- The persisted move is usually a single `positionPatch` on an `authorityPiece`, plus optional connection patches (`examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:1164`, `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:1187`).
- The visible piece the user grabbed is `drag.originPiece`; the persisted authority piece may be different when a connected component is moved or snapping chooses a different authority.

## Suggested Implementation Direction

- Replace the free pointer cursor signal with a move-completed signal from `JigsawBoard.finishDrag`.
- Add a board callback shaped around the product behavior, for example `onPieceMoved(event)`, rather than reusing `onBoardPointerMove`.
- Send the social cursor once after a successful piece move, using the final rendered position of the moved piece.
- Include enough data in the social cursor message to identify intent:
  - `piece: number`
  - final board-space anchor point, likely the center or top-left of `drag.originPiece`
  - optional `target` or `space` if sub-board/surface support is needed later
- Keep stale cursor expiry (`socialCursorStaleAfterMs = 15_000`) unless product wants last-moved markers to persist longer.

## Edge Cases

- Multi-piece components: if a player drags a connected group, "last piece moved" could mean the grabbed piece (`drag.originPiece`) or the persisted authority piece. The grabbed piece is probably what players expect visually.
- Snapping: after snapping, the final position may shift slightly because new connections alter the projected layout. The cursor should ideally use the post-drop projected position, not the raw pointer location.
- Sub-boards: current cursor overlay only uses main-board `boardToViewport`. If a player moves a piece inside a sub-board, a piece-based cursor needs either sub-board-aware rendering or a rule to suppress markers for sub-board moves.
- Surface boards (`torus`/`mobius`): final positions can be canonicalized or wrapped. A marker tied to raw board coordinates may appear in a surprising equivalent location unless rendered from the projected piece position.
- Double-tap jump to sub-board: `finishDrag` can move a piece through `jumpPieceToNearestSubBoard` and return before the normal drop flow. Decide whether this counts as "moved" for cursor purposes.
- Local-only unplaced pieces: dragging an unplaced piece can remove it from local layout after it becomes placed. The cursor should be published only for moves that dispatch document patches, not just local staging.

## Tests To Update/Add

- Update `examples/react-crdt/tests/peerjs/jigsaw-strangers-invite.spec.ts`, which currently proves cursor presence by calling `movePointerOverBoard` and expecting `.jigsawStrangersCursor` to appear. That should become an actual piece move.
- Update social protocol/state tests for the new cursor payload if adding `piece` or changing fields.
- Add a focused component/unit test around `JigsawBoard` or `JigsawStrangersGame` asserting no cursor is sent for ordinary board pointer movement and a cursor is sent after a piece drop.

## Open Questions

1. Should the marker appear over the piece the user grabbed, or over the authority piece whose position was persisted?
    - whichever is easier. let's not store any extra data.
2. Should the marker persist for only the existing 15 seconds, until that same player moves another piece, or until they disconnect?
    - whichever of those all comes first
3. Should moves into or within sub-boards show a cursor marker, and if so should it render inside the sub-board panel?
    - yes. if user A is moving stuff in a subboard, and user B has it closed, the cursor should render over the pill
4. Should the cursor publish while a drag is in progress over the actively moved piece, or only after the drop completes?
    - no, only after drop completes
5. Does a double-tap jump to a sub-board count as "moved" for cursor display?
    - sure
