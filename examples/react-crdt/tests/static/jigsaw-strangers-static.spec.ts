import {expect, test} from '@playwright/test';
import {createTempPeerMeshLobbyDbPath, startPeerMeshLobby} from '../helpers/lobby';
import {startPeerServer} from '../helpers/peer';
import {createPublicJigsawGame, routeCatalogImages} from '../helpers/jigsawStrangers';

test('built jigsaw strangers app can create a public game', async ({browser}, testInfo) => {
    test.setTimeout(120_000);
    const peerServer = await startPeerServer();
    const lobby = await startPeerMeshLobby({dbPath: await createTempPeerMeshLobbyDbPath(testInfo)});
    const context = await browser.newContext();

    try {
        await routeCatalogImages(context);
        const page = await context.newPage();
        await page.goto('/jigsaw-strangers.html');
        await expect(page.getByRole('heading', {name: 'Puzzles With Strangers'})).toBeVisible();

        const gameId = await createPublicJigsawGame(page);
        expect(gameId).toBeTruthy();
        await expect(page.getByRole('status', {name: 'Listed in public lobby'})).toBeVisible();
    } finally {
        await context.close().catch(() => {});
        await lobby.stop();
        await peerServer.stop();
    }
});
