import {expect, test} from '@playwright/test';
import {
    createTempPeerMeshLobbyDbPath,
    E2E_PEER_MESH_LOBBY_URL,
    startPeerMeshLobby,
} from '../helpers/lobby';
import {startPeerServer} from '../helpers/peer';
import {
    copyInviteUrl,
    createPublicJigsawGame,
    dragFirstHitTestablePiece,
    dragPieceBy,
    expectJigsawStrangersReady,
    expectNoJigsawAlerts,
    expectPieceMovedOnPeer,
    firstHitTestablePiece,
    gameIdFromPage,
    joinFirstPublicJigsawGame,
    pieceBoundingBox,
    resumeCurrentJigsawGameAfterReload,
    routeCatalogImages,
} from '../helpers/jigsawStrangers';

test('public guest refreshes and rejoins the live puzzle', async ({browser}, testInfo) => {
    test.setTimeout(120_000);
    const peerServer = await startPeerServer();
    const lobby = await startPeerMeshLobby({dbPath: await createTempPeerMeshLobbyDbPath(testInfo)});
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext();

    try {
        await routeCatalogImages(hostContext);
        await routeCatalogImages(guestContext);
        const hostPage = await hostContext.newPage();
        const guestPage = await guestContext.newPage();

        await createPublicJigsawGame(hostPage);
        await joinFirstPublicJigsawGame(guestPage);

        const moved = await dragFirstHitTestablePiece(guestPage, {x: 72, y: 48});
        await expectPieceMovedOnPeer(hostPage, moved.piece.piece, moved.before);

        await resumeCurrentJigsawGameAfterReload(guestPage, {peers: 2});
        await expect(hostPage.getByText('2 peers')).toBeVisible({timeout: 15_000});
        await expectNoJigsawAlerts(guestPage);

        const secondMove = await firstHitTestablePiece(guestPage);
        expect(secondMove).toBeTruthy();
        const hostPieceBefore = await pieceBoundingBox(hostPage, secondMove!.piece);
        expect(hostPieceBefore).toBeTruthy();
        await dragPieceBy(guestPage, secondMove!, {x: -48, y: 32});
        await expectPieceMovedOnPeer(hostPage, secondMove!.piece, hostPieceBefore!);
    } finally {
        await guestContext.close().catch(() => {});
        await hostContext.close().catch(() => {});
        await lobby.stop();
        await peerServer.stop();
    }
});

test('public host refreshes while a guest remains connected', async ({browser}, testInfo) => {
    test.setTimeout(120_000);
    const peerServer = await startPeerServer();
    const lobby = await startPeerMeshLobby({dbPath: await createTempPeerMeshLobbyDbPath(testInfo)});
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext();

    try {
        await hostContext.grantPermissions(['clipboard-read', 'clipboard-write']);
        await routeCatalogImages(hostContext);
        await routeCatalogImages(guestContext);
        const hostPage = await hostContext.newPage();
        const guestPage = await guestContext.newPage();

        await createPublicJigsawGame(hostPage);
        await joinFirstPublicJigsawGame(guestPage);

        const moved = await dragFirstHitTestablePiece(hostPage, {x: 64, y: 42});
        await expectPieceMovedOnPeer(guestPage, moved.piece.piece, moved.before);

        await resumeCurrentJigsawGameAfterReload(hostPage, {peers: 2});
        await expect(guestPage.getByText('2 peers')).toBeVisible({timeout: 15_000});
        await expectNoJigsawAlerts(hostPage);

        const guestMove = await firstHitTestablePiece(guestPage);
        expect(guestMove).toBeTruthy();
        const refreshedHostBefore = await pieceBoundingBox(hostPage, guestMove!.piece);
        expect(refreshedHostBefore).toBeTruthy();
        await dragPieceBy(guestPage, guestMove!, {x: -36, y: 54});
        await expectPieceMovedOnPeer(hostPage, guestMove!.piece, refreshedHostBefore!);

        const invite = await copyInviteUrl(hostPage);
        expect(new URL(invite).searchParams.get('peer')).toBeTruthy();
        expect(new URL(invite).searchParams.get('game')).toBe(gameIdFromPage(hostPage));
    } finally {
        await guestContext.close().catch(() => {});
        await hostContext.close().catch(() => {});
        await lobby.stop();
        await peerServer.stop();
    }
});

test('public game continues when manual lobby archive endpoint is unavailable', async ({browser}, testInfo) => {
    test.setTimeout(100_000);
    const peerServer = await startPeerServer();
    const lobby = await startPeerMeshLobby({dbPath: await createTempPeerMeshLobbyDbPath(testInfo)});
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext();

    try {
        await routeCatalogImages(hostContext);
        await routeCatalogImages(guestContext);
        const hostPage = await hostContext.newPage();
        const guestPage = await guestContext.newPage();

        const gameId = await createPublicJigsawGame(hostPage);
        await joinFirstPublicJigsawGame(guestPage);

        const archiveResponse = await hostPage.request.post(`${E2E_PEER_MESH_LOBBY_URL}/api/games/${gameId}/archive`, {
            data: {},
        });
        expect(archiveResponse.status()).toBe(404);
        const listResponse = await hostPage.request.get(`${E2E_PEER_MESH_LOBBY_URL}/api/games`);
        expect((await listResponse.json()).games.map((game: {gameId: string}) => game.gameId)).toContain(gameId);

        const moved = await dragFirstHitTestablePiece(hostPage, {x: 70, y: 34});
        await expectPieceMovedOnPeer(guestPage, moved.piece.piece, moved.before);
    } finally {
        await guestContext.close().catch(() => {});
        await hostContext.close().catch(() => {});
        await lobby.stop();
        await peerServer.stop();
    }
});

test('public guest rejoins after the original creator leaves', async ({browser}, testInfo) => {
    test.setTimeout(140_000);
    const peerServer = await startPeerServer();
    const lobby = await startPeerMeshLobby({dbPath: await createTempPeerMeshLobbyDbPath(testInfo)});
    const hostContext = await browser.newContext();
    const guestAContext = await browser.newContext();
    const guestBContext = await browser.newContext();

    try {
        await routeCatalogImages(hostContext);
        await routeCatalogImages(guestAContext);
        await routeCatalogImages(guestBContext);
        const hostPage = await hostContext.newPage();
        const guestAPage = await guestAContext.newPage();
        const guestBPage = await guestBContext.newPage();

        await createPublicJigsawGame(hostPage);
        await joinFirstPublicJigsawGame(guestAPage);
        await joinFirstPublicJigsawGame(guestBPage, {peers: 3});
        await expect(hostPage.getByText('3 peers')).toBeVisible({timeout: 15_000});
        await expect(guestAPage.getByText('3 peers')).toBeVisible({timeout: 15_000});
        await expect(guestBPage.getByText('3 peers')).toBeVisible({timeout: 15_000});

        await hostContext.close();
        await expect(guestAPage.getByText('2 peers')).toBeVisible({timeout: 20_000});
        await expect(guestBPage.getByText('2 peers')).toBeVisible({timeout: 20_000});

        const piece = await firstHitTestablePiece(guestAPage);
        expect(piece).toBeTruthy();
        const before = await pieceBoundingBox(guestBPage, piece!.piece);
        expect(before).toBeTruthy();
        await dragPieceBy(guestAPage, piece!, {x: 66, y: 44});
        await expectPieceMovedOnPeer(guestBPage, piece!.piece, before!);

        await resumeCurrentJigsawGameAfterReload(guestAPage, {peers: 2});
        await expect(guestBPage.getByText('2 peers')).toBeVisible({timeout: 20_000});
        await expectNoJigsawAlerts(guestAPage);
    } finally {
        await guestBContext.close().catch(() => {});
        await guestAContext.close().catch(() => {});
        await hostContext.close().catch(() => {});
        await lobby.stop();
        await peerServer.stop();
    }
});

test('repeated public refresh does not immediately fill the lobby', async ({browser}, testInfo) => {
    test.setTimeout(120_000);
    const peerServer = await startPeerServer();
    const lobby = await startPeerMeshLobby({dbPath: await createTempPeerMeshLobbyDbPath(testInfo)});
    const hostContext = await browser.newContext();

    try {
        await routeCatalogImages(hostContext);
        const hostPage = await hostContext.newPage();

        const gameId = await createPublicJigsawGame(hostPage);
        for (let index = 0; index < 3; index++) {
            await resumeCurrentJigsawGameAfterReload(hostPage);
        }

        const listResponse = await hostPage.request.get(`${E2E_PEER_MESH_LOBBY_URL}/api/games`);
        expect(listResponse.ok()).toBe(true);
        const payload = await listResponse.json();
        const game = payload.games.find((entry: {gameId: string}) => entry.gameId === gameId);
        expect(game).toBeTruthy();
        expect(game.activePeerCount).toBeGreaterThanOrEqual(1);
        expect(game.maxPlayers).toBeGreaterThanOrEqual(game.activePeerCount);
        expect(game.kind).toBe('jigsaw');
    } finally {
        await hostContext.close().catch(() => {});
        await lobby.stop();
        await peerServer.stop();
    }
});
