# React CRDT E2E

Playwright coverage spanning the React CRDT super-app, standalone apps, server, PeerJS, and mesh
lobby lives here.

```sh
pnpm --filter @umkehr/example-react-crdt-e2e typecheck
pnpm --filter @umkehr/example-react-crdt-e2e test:smoke
pnpm --filter @umkehr/example-react-crdt-e2e test:server
pnpm --filter @umkehr/example-react-crdt-e2e test:peerjs
pnpm --filter @umkehr/example-react-crdt-e2e test:local-first
pnpm --filter @umkehr/example-react-crdt-e2e test:jigsaw-static
pnpm --filter @umkehr/example-react-crdt-e2e test:jigsaw-performance
pnpm --filter @umkehr/example-react-crdt-e2e test:standalones
```

Configs start targets through workspace filters. Ports and service URLs retain the existing
`UMKEHR_E2E_*` environment overrides.
