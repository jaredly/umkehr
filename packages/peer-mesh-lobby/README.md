# Peer Mesh Lobby

Reusable public discovery and admission lobby for browser games that form their own PeerJS mesh.

The root package export is runtime-neutral. It does not import Bun, Cloudflare, or a concrete SQLite driver.

```ts
import {
    createPeerMeshLobbyHandler,
    handleLobbyRequest,
    SqlitePublicLobbyStore,
    type SyncSqliteInteractor,
} from '@umkehr/peer-mesh-lobby';
```

Runtime-specific helpers are exposed through secondary entry points:

```ts
import {startPeerMeshLobbyFromBunEnv} from '@umkehr/peer-mesh-lobby/bun';
import worker, {PeerMeshLobbyDurableObject} from '@umkehr/peer-mesh-lobby/cloudflare';
```

## Storage

The reusable store accepts a synchronous SQLite interactor and an admission token provider. The package ships Bun and Cloudflare adapters, but does not depend on a generic Node SQLite package.

```ts
const store = new SqlitePublicLobbyStore({
    sqlite,
    config,
    tokens,
});

const handleRequest = createPeerMeshLobbyHandler({
    store,
    allowedOrigins: ['https://app.example'],
});
```

## Executable Example

The Bun executable wrapper and full deployment notes live in `examples/peer-mesh-lobby`.

## Scope

The lobby only handles public discovery, admission, and recent bootstrap peers. It does not store game documents, CRDT history, PeerJS mesh messages, artifacts, images, image URLs, previews, or attribution. Game state remains browser-side and is exchanged peer-to-peer.

