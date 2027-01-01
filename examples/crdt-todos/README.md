# CRDT todos

The finished example from the [CRDT getting started guide](../../docs/crdt/getting-started.md): a todo
list that two browser tabs edit at once, with no server.

From the repository root:

```sh
pnpm install
pnpm run build
pnpm --filter @umkehr/example-crdt-todos dev
```

Open the printed address in two tabs.

The guide quotes the files in `src/` word for word, and `packages/umkehr/src/readme.test.ts` fails if
they drift apart. Change both together.
