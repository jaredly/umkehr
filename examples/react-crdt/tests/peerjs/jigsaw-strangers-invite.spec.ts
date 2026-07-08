import {expect, test, type BrowserContext, type Page} from '@playwright/test';
import {createTempLobbyDbPath, E2E_JIGSAW_LOBBY_URL, startJigsawLobby} from '../helpers/lobby';
import {startPeerServer} from '../helpers/peer';

const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mP8z8AARLJgwiM3AAB9hQICnZnp5QAAAABJRU5ErkJggg==',
    'base64',
);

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
        await hostPage.getByLabel('Pieces').selectOption('9');
        await hostPage.getByRole('button', {name: 'Start private game'}).click();
        await expect(hostPage.getByTestId('jigsaw-viewport')).toBeVisible();

        const copyInvite = hostPage.getByRole('button', {name: 'Copy invite'});
        await expect(copyInvite).toBeEnabled({timeout: 10_000});
        await copyInvite.click();
        await expect(hostPage.getByText('Invite copied')).toBeVisible();

        const inviteUrl = await readClipboardText(hostPage);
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
        await hostPage.getByLabel('Pieces').selectOption('9');
        await hostPage.getByRole('button', {name: 'Start private game'}).click();
        await expect(hostPage.getByTestId('jigsaw-viewport')).toBeVisible();

        const copyInvite = hostPage.getByRole('button', {name: 'Copy invite'});
        await expect(copyInvite).toBeEnabled({timeout: 10_000});
        await copyInvite.click();
        const firstInviteUrl = await readClipboardText(hostPage);
        expect(firstInviteUrl, testInfo.title).toContain('/jigsaw-strangers.html?');

        const firstGuestPage = await firstGuestContext.newPage();
        await firstGuestPage.goto(firstInviteUrl);
        await expect(firstGuestPage.getByText('Joined by invite')).toBeVisible({timeout: 15_000});
        await expect(firstGuestPage.getByText('2 peers')).toBeVisible({timeout: 10_000});

        await firstGuestContext.close();

        await copyInvite.click();
        const replacementInviteUrl = await readClipboardText(hostPage);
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
    const lobby = await startJigsawLobby({dbPath: await createTempLobbyDbPath(testInfo)});
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext();

    try {
        await routeCatalogImages(hostContext);
        await routeCatalogImages(guestContext);
        const hostPage = await hostContext.newPage();

        await hostPage.goto('/jigsaw-strangers.html');
        await hostPage.getByRole('button', {name: 'Create public game'}).click();
        await hostPage.getByLabel('Pieces').selectOption('9');
        await hostPage.getByLabel('Image source').selectOption('catalog');
        await hostPage
            .locator('select')
            .filter({has: hostPage.locator('option[value="nasa-iss-aurora-glow"]')})
            .selectOption('nasa-iss-aurora-glow');
        await hostPage.getByRole('button', {name: 'Start public game'}).click();
        await expect(hostPage.getByTestId('jigsaw-viewport')).toBeVisible({timeout: 20_000});
        await expect(hostPage.getByText('Listed in public lobby')).toBeVisible({timeout: 10_000});

        const lobbyResponse = await hostPage.request.get(`${E2E_JIGSAW_LOBBY_URL}/api/games`);
        expect(lobbyResponse.ok()).toBe(true);
        const lobbyPayload = await lobbyResponse.json();
        expect(lobbyPayload.games).toHaveLength(1);
        expect(JSON.stringify(lobbyPayload.games)).not.toMatch(/Aurora|NASA|image|dataUrl|attribution/i);

        const guestPage = await guestContext.newPage();
        await guestPage.goto('/jigsaw-strangers.html');
        await guestPage.getByRole('button', {name: 'Public lobby'}).click();
        await expect(guestPage.getByText('9 piece Rectangular')).toBeVisible({timeout: 10_000});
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
        await hostPage.getByLabel('Pieces').selectOption('9');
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

async function readClipboardText(page: Page) {
    return page.evaluate(() => navigator.clipboard.readText());
}

async function copyInviteUrl(page: Page) {
    const copyInvite = page.getByRole('button', {name: 'Copy invite'});
    await expect(copyInvite).toBeEnabled({timeout: 10_000});
    await copyInvite.click();
    await expect(page.getByText('Invite copied')).toBeVisible();
    return readClipboardText(page);
}

async function routeCatalogImages(context: BrowserContext) {
    await context.route('https://www.nasa.gov/**', (route) =>
        route.fulfill({
            status: 200,
            contentType: 'image/png',
            headers: {'access-control-allow-origin': '*'},
            body: tinyPng,
        }),
    );
}

async function movePointerOverBoard(page: Page) {
    const box = await page.getByTestId('jigsaw-viewport').boundingBox();
    expect(box).toBeTruthy();
    await page.mouse.move(box!.x + box!.width * 0.3, box!.y + box!.height * 0.3);
    await page.mouse.move(box!.x + box!.width * 0.55, box!.y + box!.height * 0.45, {steps: 8});
}

async function firstHitTestablePiece(page: Page) {
    return page.evaluate(() => {
        const viewport = document.querySelector('[data-testid="jigsaw-viewport"]');
        if (!viewport) return null;
        const viewportRect = viewport.getBoundingClientRect();
        for (const piece of document.querySelectorAll<HTMLElement>('.jigsawPiece:not([aria-hidden="true"])')) {
            const rect = piece.getBoundingClientRect();
            const center = {
                x: rect.left + rect.width / 2,
                y: rect.top + rect.height / 2,
            };
            if (
                center.x < viewportRect.left ||
                center.x > viewportRect.right ||
                center.y < viewportRect.top ||
                center.y > viewportRect.bottom
            ) {
                continue;
            }
            if (!document.elementsFromPoint(center.x, center.y).includes(piece)) continue;
            const pieceId = Number(piece.dataset.piece);
            if (!Number.isInteger(pieceId)) continue;
            return {piece: pieceId, center};
        }
        return null;
    });
}

async function pieceBoundingBox(page: Page, piece: number) {
    return page.locator(`.jigsawPiece[data-piece="${piece}"]:not([aria-hidden="true"])`).first().boundingBox();
}

async function activeTransformAnimations(page: Page, piece: number) {
    return page
        .locator(`.jigsawPiece[data-piece="${piece}"]:not([aria-hidden="true"])`)
        .first()
        .evaluate((element) =>
            element
                .getAnimations()
                .filter((animation) => animation.playState !== 'finished')
                .filter((animation) =>
                    animation.effect
                        ?.getKeyframes()
                        .some((keyframe) => typeof keyframe.transform === 'string' && keyframe.transform.length > 0),
                ).length,
        );
}
