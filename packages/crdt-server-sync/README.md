# CRDT Server Sync

`@umkehr/crdt-server-sync` is the framework-independent persistence and synchronization layer for
Umkehr server-backed applications. It provides protocol v4 types, persisted replicas with explicit
HLC state, a typed metadata envelope, a partitioned IndexedDB store, a headless replica controller,
WebSocket live sync, and inactive-document HTTP polling.

React applications can use `useServerReplica` from
`@umkehr/react-crdt-architecture-server` to adapt a controller to `SyncedTransport`. Server hosts
can consume the protocol and poll contracts without importing React. Authentication, authorization,
provisioning endpoints, and application metadata reconciliation remain injected host concerns.

## Verification

```sh
pnpm --filter @umkehr/crdt-server-sync typecheck
pnpm --filter @umkehr/crdt-server-sync test
pnpm --filter @umkehr/crdt-server-sync build
```
