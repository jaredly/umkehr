# Jigsaw With Strangers

Private PeerJS-mesh standalone and owner of the normal jigsaw `RegisteredApp` consumed by the
super-app.

```sh
pnpm --filter @umkehr/app-jigsaw-with-strangers dev
pnpm --filter @umkehr/app-jigsaw-with-strangers build
pnpm --filter @umkehr/app-jigsaw-with-strangers test
```

Configure PeerJS with `VITE_UMKEHR_PEERJS_*` and the public lobby with
`VITE_PEER_MESH_LOBBY_URL`. Point persisted-game login, listing, artifacts, and WebSockets at the
combined Cloudflare Worker with `VITE_JIGSAW_PERSISTED_URL`. It defaults to the app origin.
