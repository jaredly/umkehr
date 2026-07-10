# Implementation Log: SVG Jigsaw Renderer

## 2026-07-10

- Started implementation against the current dirty worktree. Noted existing jigsaw changes outside this task, including sub-board viewport gestures and board background toggling; the SVG work will preserve those paths.
- Scope follows the inline research decisions: full SVG piece renderer, shared image atlases, per-piece dark borders, consistent screen-width stroke, and mask-based pointer hit testing.
- Workaround/decision: atlas canvases will use logical source pixels rather than the existing per-piece high-DPI backing scale. A high-DPI `3 x 3` torus atlas would be too large for bigger custom images.
- Implemented the first full renderer pass in `JigsawBoard.tsx`: shared atlas hook, SVG piece renderer, per-piece dark border, and pointer-down moved to an SVG hit path. Kept solved preview rendering unchanged.
- `npm exec tsc` and the local `tsc` binary both printed a shell-level `Error connecting to agent: Operation not permitted` warning under the login shell, so reran the local compiler with shell startup disabled. TypeScript passed.
