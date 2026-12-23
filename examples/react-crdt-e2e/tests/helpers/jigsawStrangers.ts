import {expect, type BrowserContext, type Locator, type Page} from '@playwright/test';
import {puzzleCatalogImages} from '@umkehr/react-jigsaw-app';

const tinyCatalogImage =
    '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"><rect width="4" height="3" fill="#0f766e"/></svg>';

export const E2E_JIGSAW_STRANGERS_URL =
    process.env.UMKEHR_E2E_JIGSAW_APP_URL ?? 'http://127.0.0.1:5174';

export async function openJigsawStrangersHome(page: Page) {
    await page.goto(E2E_JIGSAW_STRANGERS_URL);
}

export type JigsawPieceHit = {
    piece: number;
    center: {x: number; y: number};
};

export type PersistedJigsawPosition = {
    x: number;
    y: number;
    outer?: boolean;
    subBoardId?: string;
};

export type PersistedJigsawGameSnapshot = {
    updatedAt?: string;
    positions: Record<string, PersistedJigsawPosition>;
    connections: Record<string, number>;
};

export async function routeCatalogImages(context: BrowserContext) {
    await context.route('https://upload.wikimedia.org/**', (route) =>
        route.fulfill({
            status: 200,
            contentType: 'image/svg+xml',
            headers: {'access-control-allow-origin': '*'},
            body: tinyCatalogImage,
        }),
    );
}

export const defaultJigsawPresetId = puzzleCatalogImages[0].id;

export function catalogPrivacyPattern() {
    return new RegExp(
        `${escapeRegExp(puzzleCatalogImages[0].title)}|upload\\.wikimedia|commons\\.wikimedia|dataUrl|attribution`,
        'i',
    );
}

export async function readClipboardText(page: Page) {
    return page.evaluate(() => navigator.clipboard.readText());
}

export async function copyInviteUrl(page: Page) {
    const copyInvite = page.getByRole('button', {name: 'Copy invite'});
    await expect(copyInvite).toBeEnabled({timeout: 10_000});
    await copyInvite.click();
    await expect(page.getByRole('status', {name: 'Invite copied'})).toBeVisible();
    return readClipboardText(page);
}

export async function createPublicJigsawGame(
    page: Page,
    {
        pieceCount = '30',
        preset = defaultJigsawPresetId,
        readyTimeout = 10_000,
        waitForLobbyStatus = true,
    }: {
        pieceCount?: string;
        preset?: string;
        readyTimeout?: number;
        waitForLobbyStatus?: boolean;
    } = {},
): Promise<string> {
    await openJigsawStrangersHome(page);
    const sizeLabel = newGameSizeLabelForPieceCount(pieceCount);
    if (sizeLabel) {
        await page.getByRole('button', {name: 'Create new game'}).click();
        await page.getByLabel(sizeLabel).click();
        await choosePresetImageFromNewGameModal(page, preset);
        await page.getByRole('button', {name: 'Create game'}).click();
    } else {
        await openAdvancedJigsawCreator(page, 'public');
        await setJigsawPieceCount(page, pieceCount);
        await page.getByLabel('Image source').selectOption('catalog');
        await choosePresetImage(page, preset);
        await page.getByRole('button', {name: 'Start public game'}).click();
    }
    await expect(page.getByTestId('jigsaw-viewport')).toBeVisible({timeout: 20_000});
    if (waitForLobbyStatus) {
        await expect(page.getByRole('status', {name: 'Listed in public lobby'})).toBeVisible({
            timeout: readyTimeout,
        });
    }
    return waitForGameIdFromPage(page);
}

export async function openAdvancedJigsawCreator(
    page: Page,
    visibility: 'private' | 'public' = 'private',
) {
    await page.getByRole('button', {name: 'Create new game'}).click();
    await page.getByLabel(visibility === 'private' ? 'Private' : 'Public').click();
    await page.getByRole('button', {name: 'Advanced board creation'}).click();
    await expect(
        page.getByRole('heading', {
            name: visibility === 'private' ? 'Create Private Game' : 'Create Public Game',
        }),
    ).toBeVisible();
}

export async function choosePresetImage(page: Page, preset = defaultJigsawPresetId) {
    const image =
        puzzleCatalogImages.find((option) => option.id === preset) ?? puzzleCatalogImages[0];
    await page.getByRole('button', {name: new RegExp(escapeRegExp(image.title))}).click();
    const dialog = page.getByRole('dialog', {name: 'Choose preset'});
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', {name: new RegExp(escapeRegExp(image.title))}).click();
    await expect(dialog).toHaveCount(0);
}

export async function choosePresetImageFromNewGameModal(
    page: Page,
    preset = defaultJigsawPresetId,
) {
    const image =
        puzzleCatalogImages.find((option) => option.id === preset) ?? puzzleCatalogImages[0];
    await page.getByRole('button', {name: /Random preset/}).click();
    const dialog = page.getByRole('dialog', {name: 'Choose preset'});
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', {name: new RegExp(escapeRegExp(image.title))}).click();
    await expect(dialog).toHaveCount(0);
}

export async function setJigsawPieceCount(page: Page, pieceCount: string) {
    const shapesAcross = shapesAcrossForPieceCount(pieceCount);
    await setRangeValue(page.getByLabel('Shapes across'), shapesAcross);
    await expect(page.getByText(`${Number(pieceCount).toLocaleString()} pieces`)).toBeVisible();
}

async function setRangeValue(locator: Locator, value: string) {
    const target = Number(value);
    const {min, max, step} = await locator.evaluate((element) => {
        const input = element as HTMLInputElement;
        return {
            min: Number(input.min),
            max: Number(input.max),
            step: Number(input.step || '1'),
        };
    });
    expect(target).toBeGreaterThanOrEqual(min);
    expect(target).toBeLessThanOrEqual(max);
    const keyPresses = Math.round((target - min) / step);

    await locator.focus();
    await locator.press('Home');
    for (let index = 0; index < keyPresses; index++) {
        await locator.press('ArrowRight');
    }
    await expect(locator).toHaveValue(value);
}

function shapesAcrossForPieceCount(pieceCount: string) {
    switch (pieceCount) {
        case '9':
            return '3';
        case '12':
            return '4';
        case '30':
            return '6';
        case '60':
            return '10';
        default:
            throw new Error(`Unsupported jigsaw strangers smoke piece count: ${pieceCount}`);
    }
}

export async function joinFirstPublicJigsawGame(
    page: Page,
    {
        pieceCount = 30,
        peers = 2,
        statusVisibility = 'visible',
    }: {pieceCount?: number; peers?: number; statusVisibility?: 'visible' | 'attached'} = {},
) {
    await openJigsawStrangersHome(page);
    await expect(publicJigsawGameHeading(page, pieceCount)).toBeVisible({timeout: 10_000});
    await expect(page.getByText(catalogPrivacyPattern())).toHaveCount(0);
    await page.getByRole('button', {name: 'Join'}).click();
    await expectJigsawStrangersReady(page, {
        sourceText: 'Joined public game',
        peers,
        pieceCount,
        statusVisibility,
    });
    return waitForGameIdFromPage(page);
}

function escapeRegExp(input: string) {
    return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function publicJigsawGameHeading(page: Page, pieceCount: number | string) {
    return page.getByRole('list', {name: 'Active games'}).getByRole('heading', {
        name: new RegExp(`^${Number(pieceCount).toLocaleString()} piece\\b`),
    });
}

export async function expectJigsawStrangersReady(
    page: Page,
    {
        sourceText,
        peers,
        pieceCount = 9,
        statusVisibility = 'visible',
    }: {
        sourceText?: string;
        peers?: number;
        pieceCount?: number;
        statusVisibility?: 'visible' | 'attached';
    } = {},
) {
    await expect(page.getByTestId('jigsaw-viewport')).toBeVisible({timeout: 20_000});
    if (sourceText) {
        const source = page.getByText(sourceText, {exact: true});
        if (statusVisibility === 'visible') await expect(source).toBeVisible({timeout: 20_000});
        else await expect(source).toHaveCount(1, {timeout: 20_000});
    }
    if (peers !== undefined) {
        const peerStatus = page.getByText(`${peers} peers`, {exact: true});
        if (statusVisibility === 'visible') await expect(peerStatus).toBeVisible({timeout: 15_000});
        else await expect(peerStatus).toHaveCount(1, {timeout: 15_000});
    }
    await expect(page.locator('.jigsawPiece')).toHaveCount(pieceCount);
}

export async function openPrivateSavedJigsawGame(
    page: Page,
    gameId: string,
    {
        sourceText = 'Resumed locally',
        pieceCount = 9,
        peers,
    }: {sourceText?: string; pieceCount?: number; peers?: number} = {},
) {
    await page.goto(`${E2E_JIGSAW_STRANGERS_URL}/?game=${encodeURIComponent(gameId)}`);
    await expectJigsawStrangersReady(page, {sourceText, pieceCount, peers});
}

export async function openJigsawInviteInExistingProfile(
    page: Page,
    inviteUrl: string,
    {pieceCount = 9, peers = 2}: {pieceCount?: number; peers?: number} = {},
) {
    await page.goto(inviteUrl);
    await expectJigsawStrangersReady(page, {sourceText: 'Joined by invite', pieceCount, peers});
}

export async function resumeCurrentJigsawGameAfterReload(
    page: Page,
    {
        sourceText = 'Resumed public save',
        pieceCount = 30,
        peers,
    }: {sourceText?: string; pieceCount?: number; peers?: number} = {},
) {
    await page.reload();
    await expectJigsawStrangersReady(page, {sourceText, pieceCount, peers});
}

function newGameSizeLabelForPieceCount(pieceCount: string) {
    switch (pieceCount) {
        case '30':
            return 'Small';
        case '80':
            return 'Medium';
        case '200':
            return 'Large';
        case '500':
            return 'Huge';
        default:
            return null;
    }
}

export function gameIdFromPage(page: Page) {
    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();
    return gameId!;
}

export async function waitForGameIdFromPage(page: Page) {
    await expect
        .poll(() => new URL(page.url()).searchParams.get('game'), {
            message: 'page URL should contain a game id',
            timeout: 5_000,
        })
        .toBeTruthy();
    return gameIdFromPage(page);
}

export async function expectNoJigsawAlerts(page: Page) {
    await expect(page.getByRole('alert')).toHaveCount(0);
}

export async function movePointerOverBoard(page: Page) {
    const box = await page.getByTestId('jigsaw-viewport').boundingBox();
    expect(box).toBeTruthy();
    await page.mouse.move(box!.x + box!.width * 0.3, box!.y + box!.height * 0.3);
    await page.mouse.move(box!.x + box!.width * 0.55, box!.y + box!.height * 0.45, {steps: 8});
}

export async function firstHitTestablePiece(page: Page): Promise<JigsawPieceHit | null> {
    return hitTestablePieceExcept(page, []);
}

export async function hitTestablePieceExcept(
    page: Page,
    excludedPieceIds: readonly number[],
): Promise<JigsawPieceHit | null> {
    return page.evaluate((excluded) => {
        const excludedSet = new Set(excluded);
        const viewport = document.querySelector('[data-testid="jigsaw-viewport"]');
        if (!viewport) return null;
        const viewportRect = viewport.getBoundingClientRect();
        for (const piece of document.querySelectorAll<HTMLElement>(
            '.jigsawPiece:not([aria-hidden="true"])',
        )) {
            const pieceId = Number(piece.dataset.piece);
            if (!Number.isInteger(pieceId) || excludedSet.has(pieceId)) continue;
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
            if (
                !document
                    .elementsFromPoint(center.x, center.y)
                    .some((element) => element === piece || piece.contains(element))
            ) {
                continue;
            }
            return {piece: pieceId, center};
        }
        return null;
    }, excludedPieceIds);
}

export async function pieceBoundingBox(page: Page, piece: number) {
    return page
        .locator(`.jigsawPiece[data-piece="${piece}"]:not([aria-hidden="true"])`)
        .first()
        .boundingBox();
}

export async function dragPieceBy(
    page: Page,
    piece: JigsawPieceHit,
    delta: {x: number; y: number},
    {steps = 8}: {steps?: number} = {},
) {
    await page.mouse.move(piece.center.x, piece.center.y);
    await page.mouse.down();
    await page.mouse.move(piece.center.x + delta.x, piece.center.y + delta.y, {steps});
    await page.mouse.up();
}

export async function dragFirstHitTestablePiece(page: Page, delta: {x: number; y: number}) {
    const piece = await firstHitTestablePiece(page);
    expect(piece).toBeTruthy();
    const before = await pieceBoundingBox(page, piece!.piece);
    expect(before).toBeTruthy();
    await dragPieceBy(page, piece!, delta);
    const after = await pieceBoundingBox(page, piece!.piece);
    expect(after).toBeTruthy();
    return {piece: piece!, before: before!, after: after!};
}

export async function dragHitTestablePieceExcept(
    page: Page,
    excludedPieceIds: readonly number[],
    delta: {x: number; y: number},
) {
    const piece = await hitTestablePieceExcept(page, excludedPieceIds);
    expect(piece).toBeTruthy();
    const before = await pieceBoundingBox(page, piece!.piece);
    expect(before).toBeTruthy();
    await dragPieceBy(page, piece!, delta);
    const after = await pieceBoundingBox(page, piece!.piece);
    expect(after).toBeTruthy();
    return {piece: piece!, before: before!, after: after!};
}

export async function expectPieceMovedOnPeer(
    page: Page,
    piece: number,
    before: {x: number; y: number},
    minDistance = 20,
) {
    await expect
        .poll(
            async () => {
                const after = await pieceBoundingBox(page, piece);
                if (!after) return 0;
                return Math.hypot(after.x - before.x, after.y - before.y);
            },
            {
                message: `piece ${piece} should move on peer`,
                timeout: 10_000,
            },
        )
        .toBeGreaterThan(minDistance);
}

export async function readPersistedJigsawGameSnapshot(
    page: Page,
    gameId: string,
): Promise<PersistedJigsawGameSnapshot> {
    return page.evaluate(async (targetGameId) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open('umkehr:jigsaw-strangers');
            request.onerror = () => reject(request.error);
            request.onsuccess = () => resolve(request.result);
        });
        try {
            const record = await new Promise<any>((resolve, reject) => {
                const tx = db.transaction('games', 'readonly');
                const get = tx.objectStore('games').get(targetGameId);
                get.onerror = () => reject(get.error);
                get.onsuccess = () => resolve(get.result);
            });
            const state = record?.history?.doc?.state;
            if (!state || typeof state !== 'object') {
                throw new Error(`Saved jigsaw game ${targetGameId} was not found.`);
            }
            return {
                updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : undefined,
                positions: isRecord(state.positions) ? state.positions : {},
                connections: isRecord(state.connections) ? state.connections : {},
            };
        } finally {
            db.close();
        }

        function isRecord(value: unknown): value is Record<string, any> {
            return typeof value === 'object' && value !== null && !Array.isArray(value);
        }
    }, gameId);
}

export async function expectPersistedPiecePosition(
    page: Page,
    gameId: string,
    piece: number,
    expected?: PersistedJigsawPosition,
    tolerance = 0.001,
) {
    await expect
        .poll(
            async () => {
                const snapshot = await readPersistedJigsawGameSnapshot(page, gameId);
                const actual = snapshot.positions[String(piece)];
                if (!actual) return null;
                if (!expected) return actual;
                return positionsNear(actual, expected, tolerance) ? actual : null;
            },
            {
                message: `piece ${piece} should be persisted for game ${gameId}`,
                timeout: 10_000,
            },
        )
        .not.toBeNull();
}

export function expectPersistedPositionsToMatch(
    left: PersistedJigsawGameSnapshot,
    right: PersistedJigsawGameSnapshot,
    pieces: readonly number[],
    tolerance = 0.001,
) {
    for (const piece of pieces) {
        const key = String(piece);
        expect(left.positions[key], `left persisted position for piece ${piece}`).toBeTruthy();
        expect(right.positions[key], `right persisted position for piece ${piece}`).toBeTruthy();
        expect(
            positionsNear(left.positions[key], right.positions[key], tolerance),
            `persisted position for piece ${piece} should match`,
        ).toBe(true);
    }
}

function positionsNear(
    left: PersistedJigsawPosition,
    right: PersistedJigsawPosition,
    tolerance: number,
) {
    return (
        Math.abs(left.x - right.x) <= tolerance &&
        Math.abs(left.y - right.y) <= tolerance &&
        left.outer === right.outer &&
        left.subBoardId === right.subBoardId
    );
}

export async function activeTransformAnimations(page: Page, piece: number) {
    return page
        .locator(`.jigsawPiece[data-piece="${piece}"]:not([aria-hidden="true"])`)
        .first()
        .evaluate(
            (element) =>
                element
                    .getAnimations()
                    .filter((animation) => animation.playState !== 'finished')
                    .filter((animation) =>
                        animation.effect instanceof KeyframeEffect &&
                        animation.effect
                            .getKeyframes()
                            .some(
                                (keyframe) =>
                                    typeof keyframe.transform === 'string' &&
                                    keyframe.transform.length > 0,
                            ),
                    ).length,
        );
}
