# Block Editor Styles

The block editor packages are not published to npm yet. Use them from this workspace.

Bundled block editor CSS is loaded through static entrypoints:

- `@umkehr/block-editor/style.css`: core editor shell, toolbar, block rows, options, generic popovers, retained selection, and shared drag/drop affordances.
- `@umkehr/block-editor/defaultBlockEditorPlugins.css`: core CSS plus bundled plugin CSS in full preset order.
- `@umkehr/block-editor/plugins/<plugin>.css`: individual bundled plugin CSS entrypoints.

Bundled plugins also declare `styles` metadata. `registry.styles` is deterministic and documents the
style id, owner plugin, package CSS href, and order. Use `styleImportsFromRegistry(registry)` to
read package CSS hrefs and `styleTextFromRegistry(registry)` to collect custom CSS text. The React
editor does not inject styles at runtime.

Runtime injection can be added later as long as it dedupes by style id, applies registry order,
removes styles when plugin sets change, and avoids SSR/hydration surprises.

Known follow-up: a few selectors still describe interactions between feature surfaces, such as
preview cards inside tables or slides containing headings. Those selectors stay with the feature CSS
that owns the concrete visual class for now and should be revisited during the broader theme/token
cleanup.
