# Research: missing block editor styles in `examples/app-block-notes`

## Summary

The CSS pipeline itself is working. The standalone Block Notes entrypoint loads the shared
`@umkehr/react-crdt-app` stylesheet, but it never loads the block editor stylesheet required by the
plugin preset it renders.

`BlockNotesPanel` passes `defaultBlockEditorPlugins` to `BlockRichTextEditor`
(`examples/app-block-notes/src/BlockNotesPanel.tsx:125-128`). The documented contract for that preset
is a static import of `@umkehr/block-editor/defaultBlockEditorPlugins.css`; the editor deliberately
does not inject its styles at runtime. Because the import is absent, the editor markup is rendered
without core layout/toolbar/block-row CSS or any of the feature plugin CSS.

The narrow fix is to add this import at the standalone application boundary, preferably alongside
the existing CSS import in `examples/app-block-notes/src/main.tsx`:

```ts
import '@umkehr/block-editor/defaultBlockEditorPlugins.css';
import './style.css';
```

This matches both existing full-preset consumers in the repository.

## Evidence

- `examples/app-block-notes/src/main.tsx:5` imports only `./style.css`.
- `examples/app-block-notes/src/style.css:1` imports only
  `@umkehr/react-crdt-app/styles.css`; that stylesheet supplies the shared application shell, not
  the block editor implementation styles.
- `examples/app-block-notes/src/BlockNotesPanel.tsx:10,128` imports and enables
  `defaultBlockEditorPlugins`.
- `packages/block-editor/src/defaultBlockEditorPlugins.css:1-40` is the full preset stylesheet. It
  imports the core `style.css` first, followed by every CSS file corresponding to the default plugin
  set.
- `packages/block-editor/src/style.css:1` explicitly says to use
  `defaultBlockEditorPlugins.css` for the full preset.
- `docs/block-editor-styles.md:3-12` documents static CSS entrypoints and states that the React editor
  does not inject styles at runtime.
- `packages/block-editor/package.json:16` exposes the stylesheet as the supported
  `@umkehr/block-editor/defaultBlockEditorPlugins.css` package subpath.
- `examples/block-rich-text/src/main.tsx:3` and `examples/react-crdt/src/main.tsx:2` already import
  that exact subpath. The latter explains why Block Notes can appear styled when reached through the
  composed `react-crdt` example even though its standalone app is broken.
- Git history shows the standalone `app-block-notes` entrypoint was introduced in commit
  `2f34d85f` (2026-07-15) without the preset CSS import. This looks like an omission in the new
  entrypoint rather than a later Vite or package-export regression.

## Build verification

`pnpm --filter @umkehr/app-block-notes build` succeeds under Vite 7.3.5. The emitted stylesheet is
about 53.6 kB and contains the app-shell CSS, but searches for representative editor selectors such
as `.blockList` and `.blockRow` return no matches. Those selectors are present in
`packages/block-editor/src/style.css`.

This is consistent with a missing static import: JavaScript/type checking and bundling succeed, but
the browser has no rules for the editor's class names.

## Recommended implementation and validation

1. Add `import '@umkehr/block-editor/defaultBlockEditorPlugins.css';` to
   `examples/app-block-notes/src/main.tsx`, next to the existing stylesheet import.
2. Re-run `pnpm --filter @umkehr/app-block-notes build` and confirm the emitted CSS contains core
   selectors such as `.blockList`, plus representative plugin selectors.
3. Open the standalone example and verify the toolbar, block rows, editor spacing, popovers, and at
   least one feature surface such as a table or callout. A browser-level smoke check is more useful
   than a component unit test here because jsdom will not detect missing visual CSS.

Importing the preset in `main.tsx` is preferable to importing it from `BlockNotesPanel.tsx`: it keeps
the static stylesheet at the application boundary, follows the established examples, and avoids
silently imposing global CSS when `@umkehr/app-block-notes` is consumed as a registered app. A CSS
`@import` in the local `style.css` would also bundle correctly, but is less consistent with the other
editor examples.

## Open questions

1. Should every host that registers `blockNotesApp` own this import, or should
   `@umkehr/app-block-notes` expose a documented stylesheet entrypoint that composes both its panel
   CSS and the block editor preset? The current package is private and the immediate standalone fix
   does not require a new export, but explicit ownership would prevent another host from repeating
   the omission.
    - let's not do more work than necessary here
2. Should example build/smoke coverage assert that an enabled plugin preset's declared static styles
   are included? The existing package smoke tests validate that CSS is exported, but they do not
   validate that consuming applications import it.
    - that sounds nice
3. Is the broad `@umkehr/react-crdt-app/styles.css` import intentional for this standalone app? It
   currently bundles styles for multiple app surfaces and is much larger than the Block Notes shell
   needs. This is unrelated to the missing editor styling and should not block the narrow fix, but it
   may be worth splitting application-shell CSS from example-specific CSS later.
    - yeah let's clean that up
