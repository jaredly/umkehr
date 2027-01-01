# Umkehr Examples

Run these examples from the repository root after installing and building the packages. They need Node
22.6 or later:

```sh
pnpm install
pnpm run build
pnpm --filter @umkehr/example-basic start
pnpm --filter @umkehr/example-history start
pnpm --filter @umkehr/example-tagged-union start
```

The React example is a small Vite app:

```sh
cd examples/react
pnpm dev
```

The Remix 3 example is an experimental Remix beta app and currently requires Node `>=24.3.0`:

```sh
cd examples/remix3
pnpm dev
```

## Examples

| Example | Shows |
| --- | --- |
| `basic` | Draft patches, realized patches, applying and inverting changes |
| `crdt-todos` | A todo list that two browser tabs edit at once, from the [CRDT guide](../docs/crdt/getting-started.md) |
| `history` | History dispatch, undo, redo, branching, and jump |
| `react` | `createHistoryContext`, `useValue`, preview updates, undo, and redo |
| `react-crdt` | CRDT-backed React demo apps, including todos, whiteboard, and rich-text shared notes |
| `remix3` | Remix 3 beta client components with `@umkehr/remix`, path watches, preview updates, undo, and redo |
| `tagged-union` | `$variant` with direct and callback forms |
