import {expect, test} from '@playwright/test';
import {
    createTempPeerMeshLobbyDbPath,
    E2E_PEER_MESH_LOBBY_URL,
    startPeerMeshLobby,
} from '../helpers/lobby';
import {startPeerServer} from '../helpers/peer';
import {
    activeTransformAnimations,
    copyInviteUrl,
    firstHitTestablePiece,
    movePointerOverBoard,
    pieceBoundingBox,
    publicJigsawGameHeading,
    routeCatalogImages,
    setJigsawPieceCount,
} from '../helpers/jigsawStrangers';

test('joined jigsaw strangers invite moves pieces without local remote-move animation', async ({
    browser,
}, testInfo) => {
    test.setTimeout(60_000);
    const peerServer = await startPeerServer();
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext();

    try {
        await hostContext.grantPermissions(['clipboard-read', 'clipboard-write']);
        const hostPage = await hostContext.newPage();

        await hostPage.goto('/jigsaw-strangers.html');
        await hostPage.getByRole('button', {name: 'Create private game'}).click();
        await setJigsawPieceCount(hostPage, '9');
        await hostPage.getByRole('button', {name: 'Start private game'}).click();
        await expect(hostPage.getByTestId('jigsaw-viewport')).toBeVisible();

        const inviteUrl = await copyInviteUrl(hostPage);
        expect(inviteUrl, testInfo.title).toContain('/jigsaw-strangers.html?');
        expect(new URL(inviteUrl).searchParams.get('peer')).toBeTruthy();

        const guestPage = await guestContext.newPage();
        await guestPage.goto(inviteUrl);
        await expect(guestPage.getByText('Joined by invite')).toBeVisible({timeout: 15_000});
        await expect(guestPage.getByText('2 peers')).toBeVisible({timeout: 10_000});
        await expect(guestPage.locator('.jigsawPiece')).toHaveCount(9);

        const piece = await firstHitTestablePiece(guestPage);
        expect(piece).toBeTruthy();
        const before = await pieceBoundingBox(guestPage, piece!.piece);
        expect(before).toBeTruthy();

        await guestPage.mouse.move(piece!.center.x, piece!.center.y);
        await guestPage.mouse.down();
        await guestPage.mouse.move(piece!.center.x + 72, piece!.center.y + 48, {steps: 8});
        await expect
            .poll(async () => {
                const duringDrag = await pieceBoundingBox(guestPage, piece!.piece);
                if (!duringDrag) return 0;
                return Math.hypot(duringDrag.x - before!.x, duringDrag.y - before!.y);
            }, {
                message: 'a piece in a joined invite page should follow the local pointer while dragging',
                timeout: 1_000,
            })
            .toBeGreaterThan(20);
        await guestPage.mouse.up();

        await expect
            .poll(() => activeTransformAnimations(guestPage, piece!.piece), {
                message: 'a piece moved locally from an invite page should not run remote-move transform animations',
                timeout: 500,
            })
            .toBe(0);

        const after = await pieceBoundingBox(guestPage, piece!.piece);
        expect(after).toBeTruthy();
        expect(
            Math.hypot(after!.x - before!.x, after!.y - before!.y),
            'a piece moved in a joined invite page should stay where it was dropped',
        ).toBeGreaterThan(20);
    } finally {
        await guestContext.close().catch(() => {});
        await hostContext.close().catch(() => {});
        await peerServer.stop();
    }
});

test('replacement jigsaw strangers invite ignores stale guest peers and keeps cursor presence live', async ({
    browser,
}, testInfo) => {
    test.setTimeout(80_000);
    const peerServer = await startPeerServer();
    const hostContext = await browser.newContext();
    const firstGuestContext = await browser.newContext();
    const replacementGuestContext = await browser.newContext();

    try {
        await hostContext.grantPermissions(['clipboard-read', 'clipboard-write']);
        const hostPage = await hostContext.newPage();

        await hostPage.goto('/jigsaw-strangers.html');
        await hostPage.getByRole('button', {name: 'Create private game'}).click();
        await setJigsawPieceCount(hostPage, '9');
        await hostPage.getByRole('button', {name: 'Start private game'}).click();
        await expect(hostPage.getByTestId('jigsaw-viewport')).toBeVisible();

        const firstInviteUrl = await copyInviteUrl(hostPage);
        expect(firstInviteUrl, testInfo.title).toContain('/jigsaw-strangers.html?');

        const firstGuestPage = await firstGuestContext.newPage();
        await firstGuestPage.goto(firstInviteUrl);
        await expect(firstGuestPage.getByText('Joined by invite')).toBeVisible({timeout: 15_000});
        await expect(firstGuestPage.getByText('2 peers')).toBeVisible({timeout: 10_000});

        await firstGuestContext.close();

        const replacementInviteUrl = await copyInviteUrl(hostPage);
        expect(replacementInviteUrl, testInfo.title).toContain('/jigsaw-strangers.html?');

        const replacementGuestPage = await replacementGuestContext.newPage();
        await replacementGuestPage.goto(replacementInviteUrl);
        await expect(replacementGuestPage.getByText('Joined by invite')).toBeVisible({timeout: 15_000});
        await expect(replacementGuestPage.getByText('2 peers')).toBeVisible({timeout: 10_000});

        await expect(replacementGuestPage.getByRole('alert')).toHaveCount(0);
        await replacementGuestPage.waitForTimeout(12_000);
        await expect(replacementGuestPage.getByRole('alert')).toHaveCount(0);

        await movePointerOverBoard(replacementGuestPage);
        await expect
            .poll(() => hostPage.locator('.jigsawStrangersCursor').count(), {
                message: 'replacement guest should still broadcast cursor presence after stale peer timeout',
                timeout: 5_000,
            })
            .toBeGreaterThan(0);
    } finally {
        await replacementGuestContext.close().catch(() => {});
        await firstGuestContext.close().catch(() => {});
        await hostContext.close().catch(() => {});
        await peerServer.stop();
    }
});

test('public jigsaw strangers create, join, and resume use the live lobby and PeerJS mesh', async ({
    browser,
}, testInfo) => {
    test.setTimeout(100_000);
    const peerServer = await startPeerServer();
    const lobby = await startPeerMeshLobby({dbPath: await createTempPeerMeshLobbyDbPath(testInfo)});
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext();

    try {
        await routeCatalogImages(hostContext);
        await routeCatalogImages(guestContext);
        const hostPage = await hostContext.newPage();

        await hostPage.goto('/jigsaw-strangers.html');
        await hostPage.getByRole('button', {name: 'Create public game'}).click();
        await setJigsawPieceCount(hostPage, '9');
        await hostPage.getByLabel('Image source').selectOption('catalog');
        await hostPage
            .locator('select')
            .filter({has: hostPage.locator('option[value="nasa-iss-aurora-glow"]')})
            .selectOption('nasa-iss-aurora-glow');
        await hostPage.getByRole('button', {name: 'Start public game'}).click();
        await expect(hostPage.getByTestId('jigsaw-viewport')).toBeVisible({timeout: 20_000});
        await expect(hostPage.getByRole('status', {name: 'Listed in public lobby'})).toBeVisible({timeout: 10_000});

        const lobbyResponse = await hostPage.request.get(`${E2E_PEER_MESH_LOBBY_URL}/api/games`);
        expect(lobbyResponse.ok()).toBe(true);
        const lobbyPayload = await lobbyResponse.json();
        expect(lobbyPayload.games).toHaveLength(1);
        expect(JSON.stringify(lobbyPayload.games)).not.toMatch(/Aurora|NASA|image|dataUrl|attribution/i);

        const guestPage = await guestContext.newPage();
        await guestPage.goto('/jigsaw-strangers.html');
        await guestPage.getByRole('button', {name: 'Public lobby'}).click();
        await expect(publicJigsawGameHeading(guestPage, 9)).toBeVisible({timeout: 10_000});
        await expect(guestPage.getByText(/Aurora|NASA|image-only|nasa-iss/)).toHaveCount(0);
        await guestPage.getByRole('button', {name: 'Join'}).click();
        await expect(guestPage.getByText('Joined public game')).toBeVisible({timeout: 20_000});
        await expect(guestPage.getByText('2 peers')).toBeVisible({timeout: 10_000});
        await expect(guestPage.locator('.jigsawPiece')).toHaveCount(9);

        await guestContext.close();
        await hostPage.close();

        const resumedHostPage = await hostContext.newPage();
        await resumedHostPage.goto('/jigsaw-strangers.html');
        await expect(resumedHostPage.getByRole('heading', {name: 'Saved Games'})).toBeVisible();
        await resumedHostPage.getByRole('button', {name: 'Resume'}).click();
        await expect(resumedHostPage.getByText('Resumed public save')).toBeVisible();
        await expect(resumedHostPage.getByTestId('jigsaw-viewport')).toBeVisible();
    } finally {
        await guestContext.close().catch(() => {});
        await hostContext.close().catch(() => {});
        await lobby.stop();
        await peerServer.stop();
    }
});

test('private jigsaw strangers mesh forwards invites after the original host leaves', async ({
    browser,
}, testInfo) => {
    test.setTimeout(120_000);
    const peerServer = await startPeerServer();
    const hostContext = await browser.newContext();
    const secondContext = await browser.newContext();
    const thirdContext = await browser.newContext();
    const fourthContext = await browser.newContext();

    try {
        await hostContext.grantPermissions(['clipboard-read', 'clipboard-write']);
        await secondContext.grantPermissions(['clipboard-read', 'clipboard-write']);
        const hostPage = await hostContext.newPage();

        await hostPage.goto('/jigsaw-strangers.html');
        await hostPage.getByRole('button', {name: 'Create private game'}).click();
        await setJigsawPieceCount(hostPage, '9');
        await hostPage.getByRole('button', {name: 'Start private game'}).click();
        await expect(hostPage.getByTestId('jigsaw-viewport')).toBeVisible();

        const hostInviteUrl = await copyInviteUrl(hostPage);
        expect(hostInviteUrl, testInfo.title).toContain('/jigsaw-strangers.html?');

        const secondPage = await secondContext.newPage();
        await secondPage.goto(hostInviteUrl);
        await expect(secondPage.getByText('Joined by invite')).toBeVisible({timeout: 15_000});
        await expect(secondPage.getByText('2 peers')).toBeVisible({timeout: 10_000});

        const secondInviteUrl = await copyInviteUrl(secondPage);
        expect(new URL(secondInviteUrl).searchParams.get('peer')).toBeTruthy();

        const thirdPage = await thirdContext.newPage();
        await thirdPage.goto(secondInviteUrl);
        await expect(thirdPage.getByText('Joined by invite')).toBeVisible({timeout: 20_000});
        await expect(hostPage.getByText('3 peers')).toBeVisible({timeout: 10_000});
        await expect(secondPage.getByText('3 peers')).toBeVisible({timeout: 10_000});
        await expect(thirdPage.getByText('3 peers')).toBeVisible({timeout: 10_000});
        await expect(thirdPage.locator('.jigsawPiece')).toHaveCount(9);

        await hostContext.close();
        await expect(secondPage.getByText('2 peers')).toBeVisible({timeout: 15_000});
        await expect(thirdPage.getByText('2 peers')).toBeVisible({timeout: 15_000});

        const piece = await firstHitTestablePiece(secondPage);
        expect(piece).toBeTruthy();
        const before = await pieceBoundingBox(thirdPage, piece!.piece);
        expect(before).toBeTruthy();
        await secondPage.mouse.move(piece!.center.x, piece!.center.y);
        await secondPage.mouse.down();
        await secondPage.mouse.move(piece!.center.x + 80, piece!.center.y + 42, {steps: 8});
        await secondPage.mouse.up();
        await expect
            .poll(async () => {
                const after = await pieceBoundingBox(thirdPage, piece!.piece);
                if (!after) return 0;
                return Math.hypot(after.x - before!.x, after.y - before!.y);
            }, {
                message: 'piece move from B should replicate to C after A closes',
                timeout: 10_000,
            })
            .toBeGreaterThan(20);

        const replacementInviteUrl = await copyInviteUrl(secondPage);
        const fourthPage = await fourthContext.newPage();
        await fourthPage.goto(replacementInviteUrl);
        await expect(fourthPage.getByText('Joined by invite')).toBeVisible({timeout: 20_000});
        await expect(secondPage.getByText('3 peers')).toBeVisible({timeout: 15_000});
        await expect(thirdPage.getByText('3 peers')).toBeVisible({timeout: 15_000});
        await expect(fourthPage.getByText('3 peers')).toBeVisible({timeout: 15_000});
        await expect(fourthPage.locator('.jigsawPiece')).toHaveCount(9);
    } finally {
        await fourthContext.close().catch(() => {});
        await thirdContext.close().catch(() => {});
        await secondContext.close().catch(() => {});
        await hostContext.close().catch(() => {});
        await peerServer.stop();
    }
});
