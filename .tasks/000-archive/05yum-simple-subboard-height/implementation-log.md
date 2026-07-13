# Implementation Log

- Added viewport-aware displayed subboard dimension clamping in `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`.
- Kept stored subboard dimensions unchanged as user intent, but render panels with width/height capped to the current jigsaw viewport and placement constraints.
- Updated resize handling to start from the displayed dimensions so oversized persisted values can be shrunk immediately on small viewports.
- Switched bottom-right minimap offset calculation to use displayed subboard height instead of stored height.
- Added Playwright smoke coverage for oversized resize and browser viewport shrink behavior.
- Verified with `./node_modules/.bin/tsc -p tsconfig.json --noEmit`.
- Verified with focused Playwright runs for the new clamp regression and the existing subboard navigation/resize test.

## Issues, Workarounds, Bugs

- Existing CSS uses placement-specific offsets and mobile rules, so the clamp mirrors those constants in TypeScript rather than relying only on CSS overflow.
- TypeScript emitted `Error connecting to agent: Operation not permitted` under the sandbox but exited successfully.
- Playwright emitted existing `NO_COLOR`/`FORCE_COLOR` warnings during local web-server startup; tests passed.
- No unrelated worktree changes were modified; the pre-existing untracked task folder was left in place.
