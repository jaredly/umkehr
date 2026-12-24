# Implementation Log

## Phase 1: CSS Ownership Inventory

- Audited `packages/react-crdt-app/src/styles.css` and the components that emit its class names.
- Classified feature ownership as follows:
    - generic `.jigsaw*` and jigsaw creator/preset rules: `packages/react-jigsaw-app`;
    - `.wordsearch*` and `newGameButton`: `examples/app-wordsearch`;
    - todo list/panel/control rules: `examples/app-todos`;
    - `.richNotes*`: `examples/app-rich-notes`;
    - `.whiteboard*`: `examples/app-whiteboard`;
    - resets, chrome, document management, mode shells, presence/history/server controls: shared
      `packages/react-crdt-app` stylesheet.
- Identified mixed responsive blocks at 820px, 480px, and 340px. These must be split by selector
  ownership instead of moved as whole blocks.

Issues/workarounds:

- The plan referred generally to a jigsaw app stylesheet, but the generic jigsaw components are
  package-owned. The implementation will add the CSS entrypoint to `@umkehr/react-jigsaw-app` rather
  than duplicate it in private examples.
- The source stylesheet is 3,861 lines and interleaves feature selectors in shared media blocks. A
  one-time syntax-aware migration script will mechanically preserve rule bodies and split mixed
  selector lists; generated files will then be reviewed and the migration script removed.

## Phase 2: App-Owned Stylesheet Entrypoints

- Split the monolithic shared stylesheet into:
    - 1,576 lines of shared shell/architecture CSS in `@umkehr/react-crdt-app`;
    - generic jigsaw CSS in `@umkehr/react-jigsaw-app`;
    - feature-only CSS in the word search, todos, rich notes, and whiteboard apps.
- Added feature-only `./styles.css` exports to the affected private app manifests.
- Added `@umkehr/react-jigsaw-app/styles.css`, including package build copying and CSS side-effect
  metadata.
- Updated standalone app stylesheets to compose shared shell CSS with their owning feature CSS.
- Ran `oxfmt` across all generated/mutated CSS and validated the edited package manifests as JSON.
- Confirmed representative feature selectors no longer occur in
  `packages/react-crdt-app/src/styles.css`.

Issues/workarounds:

- Existing responsive media blocks mixed shared and feature selectors. The migration split mixed
  selector lists while retaining identical declarations in each owner stylesheet.
- `examples/app-jigsaw-with-strangers` already owns separate `jigsawStrangers.css`; that file remains
  unchanged. Only the generic board/creator CSS moved to `@umkehr/react-jigsaw-app`.
- The one-time migration script was removed after the generated CSS was formatted and inspected.

## Phase 3: Block Notes Preset CSS

- Added `@umkehr/block-editor/defaultBlockEditorPlugins.css` to the standalone
  `examples/app-block-notes/src/main.tsx` entrypoint.
- Kept the import at the application boundary; `BlockNotesPanel` remains free of global stylesheet
  side effects.

Issues/workarounds:

- None.

## Phase 4: Composed Demo CSS

- Added `examples/react-crdt/src/style.css` as the single CSS composition point for shared shell,
  generic jigsaw, word search, todos, rich notes, and whiteboard styles.
- Imported the composition file from `main.tsx` and removed the shared CSS side effect from
  `App.tsx`.
- Retained the block editor preset import at the composed host entrypoint for Block Notes.

Issues/workarounds:

- Block Notes has no separate feature stylesheet beyond the block editor preset and shared shell, so
  no unnecessary app CSS export was added.
- `jigsawStrangers.css` remains included by the existing app package entrypoint; the new composition
  import supplies only the generic board CSS owned by `@umkehr/react-jigsaw-app`.

## Phase 5: Bundle-Level CSS Regression Check

- Added `examples/app-block-notes/scripts/assert-built-css.mjs` and wired it into the package build.
- The check reads all hashed CSS assets rather than assuming a filename.
- It requires `.blockList`, `.blockRow`, and `.slashCommandPopover` to cover core and default-plugin
  CSS.
- It rejects representative jigsaw, word search, todos, rich notes, and whiteboard selectors to
  prevent the monolithic stylesheet from returning unnoticed.

Issues/workarounds:

- Vite hashes and may split CSS assets, so the assertion concatenates every emitted `.css` asset and
  avoids byte-size or exact-output snapshots.

## Phase 6: Automated Verification

- Formatting and `git diff --check` passed.
- Package builds passed for `@umkehr/react-crdt-app` and `@umkehr/react-jigsaw-app`.
- `@umkehr/react-jigsaw-app` package dry-run passed and includes `dist/styles.css` in the tarball.
- Standalone builds passed for word search, todos, rich notes, whiteboard, jigsaw creator, jigsaw with
  strangers, and Block Notes.
- The Block Notes build emitted the preset selectors, excluded unrelated feature selectors, and
  passed its new post-build assertion.
- The composed `@umkehr/example-react-crdt` build passed and its CSS contains representative
  selectors for all registered feature apps plus the block editor preset.
- Tests passed:
  - `@umkehr/react-crdt-app`: 1 test;
  - `@umkehr/app-block-notes`: 2 tests;
  - `@umkehr/example-react-crdt`: 43 tests;
  - `@umkehr/react-jigsaw-app`: 176 tests.
- Compared class-like tokens in the original monolithic stylesheet with the union of the split
  stylesheets: all 279 tokens are retained.

Issues/workarounds:

- Vite reported the existing large JavaScript chunk warnings for jigsaw, Block Notes, and the
  composed demo. No CSS build failures or new warnings occurred.
- `oxfmt` initially reformatted unrelated lines and manifest ordering in touched files. That noise
  was removed; the final diff retains existing formatting outside the intended edits.

## Phase 7: Browser Verification

- Started the standalone Block Notes dev server successfully at `http://127.0.0.1:5178/`.
- Confirmed the running server responds with HTTP 200.
- Confirmed the served production build structurally through emitted CSS selector checks in desktop-
  and mobile-relevant media rules.

Issues/workarounds:

- Interactive visual verification could not be completed because the installed in-app browser
  client fails during setup with `Cannot redefine property: process`, including after resetting its
  session. The fallback Playwright CLI is not installed; three approved temporary CLI invocations
  also resolved without a `playwright` executable.
- No application runtime error was encountered. This is a verification-tooling limitation; manual
  desktop/mobile interaction remains the only uncompleted check.
