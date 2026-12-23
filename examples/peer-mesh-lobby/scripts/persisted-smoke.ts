import {createInitialCrdtHistory, initialArtifactsForApp} from '@umkehr/crdt-app';
import {documentVersionVector} from '@umkehr/crdt';
import {
    PERSISTED_CRDT_PROTOCOL_VERSION,
    parsePersistedCrdtMessage,
    serializePersistedCrdtMessage,
} from '@umkehr/persisted-crdt-game';
import {JIGSAW_SCHEMA_FINGERPRINT_HASH} from '@umkehr/react-jigsaw-app/sync-definition';
import {defaultVoronoiJigsawBoardOptions, jigsawApp} from '@umkehr/react-jigsaw-app';

const baseUrl = process.env.PERSISTED_GAME_TEST_URL ?? 'http://127.0.0.1:8787';
const username = process.env.PERSISTED_GAME_TEST_USERNAME ?? 'owner';
const password = process.env.PERSISTED_GAME_TEST_PASSWORD ?? 'local-password';
const origin = process.env.PERSISTED_GAME_TEST_ORIGIN ?? 'http://localhost:5173';
let cookie = '';

const login = await request<{user: {username: string}}>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({username, password}),
});
assert(login.body.user.username === username, 'login returned the wrong owner');
cookie = login.response.headers.get('set-cookie')?.split(';', 1)[0] ?? '';
assert(cookie, 'login did not set an owner cookie');

const requestId = `smoke-${crypto.randomUUID()}`;
const reservation = await request<{game: {gameId: string}; creationToken: string}>(
    '/api/persisted-games',
    {
        method: 'POST',
        body: JSON.stringify({
            title: 'Persisted smoke test',
            imageSource: 'stock',
            clientRequestId: requestId,
        }),
    },
);
const settings = defaultVoronoiJigsawBoardOptions();
const history = createInitialCrdtHistory(jigsawApp, settings);
const artifacts = initialArtifactsForApp(jigsawApp, settings);
await request(`/api/persisted-games/${reservation.body.game.gameId}/finalize`, {
    method: 'POST',
    body: JSON.stringify({
        creationToken: reservation.body.creationToken,
        document: history.doc,
        artifacts,
    }),
});

const first = await request<{invite: {inviteId: string; token: string}}>(
    `/api/persisted-games/${reservation.body.game.gameId}/invites`,
    {method: 'POST'},
);
await websocketBootstrap(
    reservation.body.game.gameId,
    first.body.invite.token,
    documentVersionVector(history.doc),
);
await anonymousBootstrap(reservation.body.game.gameId, first.body.invite.token);
await anonymousBootstrap(reservation.body.game.gameId, first.body.invite.token);
await request(
    `/api/persisted-games/${reservation.body.game.gameId}/invites/${first.body.invite.inviteId}`,
    {method: 'DELETE'},
);
await expectStatus(
    `/api/persisted-games/${reservation.body.game.gameId}/bootstrap`,
    401,
    first.body.invite.token,
);

const replacement = await request<{invite: {token: string}}>(
    `/api/persisted-games/${reservation.body.game.gameId}/invites`,
    {method: 'POST'},
);
await anonymousBootstrap(reservation.body.game.gameId, replacement.body.invite.token);
await request(`/api/persisted-games/${reservation.body.game.gameId}`, {method: 'DELETE'});
await expectStatus(
    `/api/persisted-games/${reservation.body.game.gameId}/bootstrap`,
    404,
    replacement.body.invite.token,
);

const directory = await request<{games: Array<{gameId: string}>}>('/api/persisted-games');
assert(
    !directory.body.games.some((game) => game.gameId === reservation.body.game.gameId),
    'deleted game remained in owner directory',
);
console.log(JSON.stringify({ok: true, gameId: reservation.body.game.gameId}));

async function anonymousBootstrap(gameId: string, token: string) {
    const result = await fetch(new URL(`/api/persisted-games/${gameId}/bootstrap`, baseUrl), {
        headers: {authorization: `Bearer ${token}`, origin},
    });
    assert(result.ok, `anonymous bootstrap failed (${result.status})`);
    const body = (await result.json()) as {document?: unknown; artifacts?: unknown[]};
    assert(body.document && Array.isArray(body.artifacts), 'bootstrap payload was incomplete');
}

async function websocketBootstrap(gameId: string, token: string, have: Record<string, string>) {
    const url = new URL(`/api/persisted-games/${gameId}/sync`, baseUrl);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    await new Promise<void>((resolve, reject) => {
        const protocol = `jigsaw-invite.${token}`;
        const socket = new WebSocket(url, protocol);
        const timer = setTimeout(() => {
            socket.close();
            reject(new Error('WebSocket snapshot handshake timed out'));
        }, 5_000);
        let snapshotEnded = false;
        let manifestReceived = false;
        socket.onopen = () =>
            socket.send(
                serializePersistedCrdtMessage({
                    version: PERSISTED_CRDT_PROTOCOL_VERSION,
                    type: 'hello',
                    gameId,
                    actorId: `smoke-${crypto.randomUUID()}`,
                    schemaFingerprintHash: JIGSAW_SCHEMA_FINGERPRINT_HASH,
                    have,
                }),
            );
        socket.onmessage = (event) => {
            const parsed = parsePersistedCrdtMessage(event.data as string);
            if (!parsed.success)
                return reject(new Error(`Invalid WebSocket message: ${parsed.reason}`));
            if (parsed.message.type === 'error')
                return reject(new Error(`WebSocket error: ${parsed.message.message}`));
            if (parsed.message.type === 'snapshot-end') snapshotEnded = true;
            if (parsed.message.type === 'artifacts') manifestReceived = true;
            if (snapshotEnded && manifestReceived) {
                clearTimeout(timer);
                socket.close(1000, 'Smoke test complete');
                resolve();
            }
        };
        socket.onerror = () => reject(new Error('WebSocket connection failed'));
    });
}

async function expectStatus(path: string, status: number, token: string) {
    const response = await fetch(new URL(path, baseUrl), {
        headers: {authorization: `Bearer ${token}`, origin},
    });
    assert(response.status === status, `${path} returned ${response.status}; expected ${status}`);
}

async function request<T = unknown>(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set('origin', origin);
    if (init.body) headers.set('content-type', 'application/json');
    if (cookie) headers.set('cookie', cookie);
    const response = await fetch(new URL(path, baseUrl), {...init, headers});
    if (!response.ok)
        throw new Error(
            `${init.method ?? 'GET'} ${path} failed (${response.status}): ${await response.text()}`,
        );
    return {response, body: (await response.json()) as T};
}

function assert(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Error(message);
}
