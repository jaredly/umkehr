import {handleLobbyRequest} from './protocol';
import {SqlitePublicLobbyStore} from './store.bun';

const port = Number(process.env.PORT ?? process.env.JIGSAW_LOBBY_PORT ?? 8788);
const databasePath = process.env.JIGSAW_LOBBY_DB ?? './jigsaw-strangers-lobby.sqlite';
const allowedOrigin = process.env.JIGSAW_LOBBY_ALLOWED_ORIGIN;
const devCors = process.env.NODE_ENV !== 'production';

const store = new SqlitePublicLobbyStore(databasePath);

Bun.serve({
    port,
    fetch(request) {
        return handleLobbyRequest(request, store, {allowedOrigin, devCors});
    },
});

console.log(`Jigsaw strangers lobby listening on http://127.0.0.1:${port}`);
