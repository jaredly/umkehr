# React CRDT Super-App

This Vite app composes the independently deployable `@umkehr/app-*` packages with the solo,
local, PeerJS, local-first, and server architecture packages. It owns only app/mode selection,
URL routing, demo chrome, and seed fixtures.

```sh
pnpm --filter @umkehr/example-react-crdt dev
pnpm --filter @umkehr/example-react-crdt build
pnpm --filter @umkehr/example-react-crdt test
```

Server mode expects `@umkehr/example-react-crdt-server` on its configured endpoint. The seed
fixture command used by the server is:

```sh
pnpm --filter @umkehr/example-react-crdt seed:server --date 2026-01-02 --size small
```

Standalone deployables live beside this package:

| Package | Standalone persistence |
| --- | --- |
| `@umkehr/app-todos` | Server |
| `@umkehr/app-whiteboard` | Server |
| `@umkehr/app-rich-notes` | Server |
| `@umkehr/app-block-notes` | Server |
| `@umkehr/app-wordsearch` | PeerJS |
| `@umkehr/app-jigsaw-with-strangers` | PeerJS mesh and lobby |
| `@umkehr/app-jigsaw-creator` | Local component tool |

Cross-package browser tests are owned by `@umkehr/example-react-crdt-e2e` in
`examples/react-crdt-e2e`.

## Dependency Direction

```text
@umkehr/crdt-app                         (data-only, no React)
        |
@umkehr/react-crdt-app                   (React contracts and shared styles)
        |
architecture packages + app packages
        |
@umkehr/example-react-crdt               (composition only)
```
