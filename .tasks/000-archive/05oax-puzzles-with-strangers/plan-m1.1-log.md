# M1.1 Implementation Log

## Changes

- Added a dedicated `jigsaw-strangers` Vite entry, HTML file, and React main file.
- Added the initial `examples/react-crdt/src/apps/jigsaw-strangers` shell with route state, invite URL helpers, placeholder screens, and app-specific CSS.
- Added a `build:jigsaw-strangers` package script.
- Added `/dist-jigsaw-strangers/` to the example app `.gitignore` to match the generated Wordsearch build output pattern.
- Added unit tests for invite URL parsing/building and initial route selection.
- Added component tests for home, invite joining, invalid invite recovery, create placeholder navigation, and saved-games placeholder navigation.

## Issues And Notes

- M1.1 intentionally uses placeholder UI only. It does not create real jigsaw documents, use IndexedDB, open PeerJS, or render a jigsaw board.
- The create screen routes to a temporary placeholder `playing` state with a generated game id. This is a scaffold for later M1 steps.
- Invite URL creation currently emits only `game` and `peer` query params and strips unrelated params/hash from the generated URL.
- No workaround was needed for the dedicated Vite config; it follows the existing Wordsearch PeerJS config pattern.
- `npm run build:jigsaw-strangers` printed `Error connecting to agent: Operation not permitted` before running, but TypeScript and Vite both completed successfully.
- Starting the dev server inside the sandbox failed with `listen EPERM: operation not permitted 127.0.0.1:5176`; rerunning with approved escalation started Vite successfully.

## Verification

- `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- `npm run build:jigsaw-strangers` from `examples/react-crdt`
- `npm exec vite -- --config vite.jigsaw-strangers.config.ts --host 127.0.0.1 --port 5176` from `examples/react-crdt`
- `curl -I http://127.0.0.1:5176/jigsaw-strangers.html`
