# Plan M1.2 Log

## Progress

- Started by reading the existing `jigsaw-strangers` route shell, placeholder create/play screens, the generic `JigsawApp` document initializer, and the jigsaw artifact/runtime helpers.
- Found that upload validation and browser canvas image processing were still local to `JigsawApp.tsx`; these need extraction for the private-game flow.
- Found that initial CRDT history and artifacts can be created through existing `createInitialCrdtHistory`, `initialArtifactsForApp`, and `loadSerializedArtifacts` helpers.
- Added `jigsawImageProcessing.ts` and updated `JigsawApp.tsx` to import shared image upload helpers.
- Added private-game session/settings types and a `createPrivateJigsawGameSession` helper that validates through the existing jigsaw document initializer, creates serializable CRDT history, creates serialized artifacts, and deliberately loads them into the jigsaw artifact store.
- Replaced the disabled create-private placeholder with a controlled form for piece count, board type, surface, tabs, and optional image upload. Selected images are processed immediately and reprocessed if image-affecting settings change.
- Updated the playing placeholder to receive a real private game session, reload its artifacts defensively, and display session settings plus artifact summary.
- Added focused tests for private session construction, invalid settings, custom image artifacts, create-flow settings, hat surface forcing, and oversized image validation.
- Ran focused Vitest suite: `privateGame.test.ts`, `inviteUrl.test.ts`, and `JigsawStrangersApp.test.tsx` all passed.
- Ran `npm run build:jigsaw-strangers`; TypeScript and Vite production build passed.
- Started Vite for manual checking. Port `5176` was already occupied, so the app is running at `http://127.0.0.1:5177/jigsaw-strangers.html`.
- Browser smoke checked no-image creation with 60-piece Voronoi torus tabs-on settings; the playing placeholder showed real session settings and `1 (board)`.
- Browser smoke checked hat board behavior after selecting Mobius; surface was forced to `plane` and disabled.
- Browser smoke checked a tiny in-memory PNG upload; the form reached `tiny.png ready`, then the playing placeholder showed `2 (board, image)` and image name `tiny.png`.
- After hardening the session history cloning, reran focused Vitest suite and `build:jigsaw-strangers`; both still passed.

## Issues And Notes

- The existing generic jigsaw initializer processes image files during `documentInit.prepare`, not immediately when the file is selected. The strangers create flow will process immediately so the create button can reflect image readiness.
- Initial private-game artifact tests expected board type/tabs as explicit serialized fields, but the current jigsaw board artifact contract carries those settings in generated geometry plus the title. Updated tests to assert the existing artifact shape instead of inventing new fields.
- The Browser plugin had no available browser backend in this session, and Playwright's bundled Chromium was not installed. Used escalated local headless Chrome commands for manual smoke checks instead.
- `npm run build:jigsaw-strangers` printed a non-fatal `Error connecting to agent: Operation not permitted` before the npm script output; the build still completed successfully.
