examples/react-crdt has become quite a large endeavor in its own right, with multiple vite configs & entrypoints, as well as a quite involved `lib` directory, and several independent `apps`. Can you look into a possible refactor (using dosido, see .claude/skills/dosido), where we
- split the `apps` into separate packages that are independently deployable
- but also have those `app-*` packages be consumable as libraries, so we can still have a unified `react-crdt` app that vendors all of the individual apps in the way it currently does
- breaking up src/lib into multiple packages (whatever makes sense)

For example, we'll want an `app-jigsaw-with-strangers` standalone app, which exposes a `RegisteredApp` for the react-crdt super-app, but itself only needs the 'peerjs-mesh' persistence architecture for its independent deployable version.
We'll also want an `app-jigsaw-creator` standalone (which doesn't expose a RegisteredApp, but rather the `JigsawBoardCreator` jsx component).
`app-wordsearch` will be a standalone as well.
The other `app-*` packages don't currently have their own vite deployment configs, but we can have them follow the jigsaw-with-strangers pattern.
