# Jigsaw With Strangers

Private PeerJS-mesh standalone and owner of the normal jigsaw `RegisteredApp` consumed by the
super-app.

```sh
pnpm --filter @umkehr/app-jigsaw-with-strangers dev
pnpm --filter @umkehr/app-jigsaw-with-strangers build
pnpm --filter @umkehr/app-jigsaw-with-strangers test
```

Configure PeerJS with `VITE_UMKEHR_PEERJS_*`.

## Local Backends

The browser accesses the lobby and persisted-game Worker directly. Start the Bun lobby with local
CORS enabled:

```sh
PEER_MESH_LOBBY_DEV_CORS=1 pnpm --filter @umkehr/example-peer-mesh-lobby dev
```

This listens on `http://127.0.0.1:8788`. To use login and persisted games at the same time, also
start the combined Wrangler Worker, which defaults to `http://127.0.0.1:8787`:

```sh
pnpm --filter @umkehr/example-peer-mesh-lobby dev:worker
```

The checked-in `.env.development` configures:

- `VITE_PEER_MESH_LOBBY_URL=http://127.0.0.1:8788/api`
- `VITE_JIGSAW_PERSISTED_URL=http://127.0.0.1:8787`

`VITE_PEER_MESH_LOBBY_URL` is the full lobby API base and includes `/api`.
`VITE_JIGSAW_PERSISTED_URL` is a Worker origin without `/api`; the persisted client appends its
HTTP and WebSocket paths. Override either value with shell variables or an ignored `.env.local`.

## Production Backends

The checked-in `.env.production` points both services at
`https://peer-mesh-lobby.jaredly.workers.dev`, with `/api` included only in the lobby base.

Because browser requests are cross-origin, the deployed Worker must include
`https://jaredforsyth.com` in both `PEER_MESH_LOBBY_ALLOWED_ORIGINS` and
`PERSISTED_GAME_ALLOWED_ORIGINS`.
