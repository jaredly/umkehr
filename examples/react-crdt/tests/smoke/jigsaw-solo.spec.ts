import {expect, test} from '@playwright/test';
import {openApp, uniqueTestDocId} from '../helpers/app';
import {createDocument, openDocument} from '../helpers/documents';

test('contains jigsaw pieces and supports local canvas navigation', async ({page}, testInfo) => {
    const title = `Jigsaw smoke ${Date.now()}`;
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId: uniqueTestDocId(testInfo, 'jigsaw'),
    });
    await createDocument(page, title);
    await openDocument(page, title);

    const panel = page.getByTestId('jigsaw-panel');
    const viewport = page.getByTestId('jigsaw-viewport');
    const canvas = page.getByTestId('jigsaw-canvas');
    const minimap = page.getByTestId('jigsaw-minimap');

    await expect(panel).toBeVisible();
    await expect(viewport).toBeVisible();
    await expect(minimap).toBeVisible();
    const initialMinimapBox = await minimap.boundingBox();
    expect(initialMinimapBox).toBeTruthy();
    expect(Math.round(initialMinimapBox!.width)).toBe(66);
    expect(Math.round(initialMinimapBox!.height)).toBe(46);
    const pieceBorders = page.locator('.jigsawPiece svg .jigsawPieceBorder');
    await expect.poll(() => pieceBorders.count()).toBeGreaterThan(0);
    const pieceCount = await pieceBorders.count();
    await expect(minimap.locator('svg path')).toHaveCount(pieceCount);
    await expect(pieceBorders).toHaveCount(pieceCount);
    await expect(page.locator('.jigsawPieceCanvas')).toHaveCount(0);
    const hitSample = await firstPieceMaskHitSample(page);
    expect(hitSample).toBeTruthy();
    expect(hitSample?.filledHitsPiece).toBe(true);
    expect(hitSample?.emptyHitsPiece).toBe(false);
    const initialMinimapTransforms = await minimapPieceTransforms(minimap);
    await expect(viewport).toHaveCSS('overflow', 'hidden');
    await expectNoPieceHitOutsideViewport(page);

    await panel.getByRole('button', {name: 'Reshuffle'}).click();
    await expect(minimap.locator('svg path')).toHaveCount(pieceCount);
    await expect.poll(() => minimapPieceTransforms(minimap)).not.toEqual(initialMinimapTransforms);
    await expectNoPieceHitOutsideViewport(page);

    const initialTransform = await canvas.evaluate((element) => getComputedStyle(element).transform);
    const viewportBox = await viewport.boundingBox();
    expect(viewportBox).toBeTruthy();
    await page.mouse.move(viewportBox!.x + viewportBox!.width / 2, viewportBox!.y + viewportBox!.height / 2);
    const initialScrollY = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(48, 36);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(initialScrollY);
    await expect
        .poll(() => canvas.evaluate((element) => getComputedStyle(element).transform))
        .not.toBe(initialTransform);

    const pannedTransform = await canvas.evaluate((element) => getComputedStyle(element).transform);
    await viewport.dispatchEvent('wheel', {
        deltaX: 0,
        deltaY: -120,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
    });
    await expect
        .poll(() => canvas.evaluate((element) => getComputedStyle(element).transform))
        .not.toBe(pannedTransform);

    const touchPinchedTransform = await canvas.evaluate((element) => getComputedStyle(element).transform);
    await pinchZoomViewport(viewport);
    await expect
        .poll(() => canvas.evaluate((element) => getComputedStyle(element).transform))
        .not.toBe(touchPinchedTransform);

    const zoomedTransform = await canvas.evaluate((element) => getComputedStyle(element).transform);
    const minimapBox = await minimap.boundingBox();
    expect(minimapBox).toBeTruthy();
    await page.mouse.click(minimapBox!.x + minimapBox!.width * 0.25, minimapBox!.y + minimapBox!.height * 0.25);
    await expect
        .poll(() => canvas.evaluate((element) => getComputedStyle(element).transform))
        .not.toBe(zoomedTransform);

    const pieceLabel = await firstHitTestablePieceLabel(page);
    expect(pieceLabel).toBeTruthy();
    const piece = panel.getByRole('button', {name: pieceLabel!, exact: true});
    const before = await piece.boundingBox();
    expect(before).toBeTruthy();
    await page.mouse.move(before!.x + before!.width / 2, before!.y + before!.height / 2);
    await page.mouse.down();
    await page.mouse.move(before!.x + before!.width / 2 + 40, before!.y + before!.height / 2 + 24);
    await page.mouse.up();
    await expect
        .poll(async () => {
            const after = await piece.boundingBox();
            if (!after) return false;
            return Math.abs(after.x - before!.x) > 1 || Math.abs(after.y - before!.y) > 1;
        })
        .toBe(true);
});

test('draws connected components without internal piece borders', async ({page}, testInfo) => {
    const title = `Jigsaw component border ${Date.now()}`;
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId: uniqueTestDocId(testInfo, 'jigsaw-component-border'),
    });
    await createDocument(page, title);
    await openDocument(page, title);

    const panel = page.getByTestId('jigsaw-panel');
    const pieceBorders = page.locator('.jigsawPiece svg .jigsawPieceBorder');
    await expect.poll(() => pieceBorders.count()).toBeGreaterThan(0);
    const pieceCount = await pieceBorders.count();
    await expect.poll(() => borderHitMismatchCount(page)).toBe(0);

    await expect(panel.getByRole('button', {name: 'Clue'})).toBeEnabled();
    await panel.getByRole('button', {name: 'Clue'}).click();

    await expect.poll(() => borderHitMismatchCount(page)).toBeGreaterThan(0);
    await expect(page.locator('.jigsawPiece svg .jigsawPieceHit')).toHaveCount(pieceCount);
});

test('requires creation options before opening a missing jigsaw document', async ({page}, testInfo) => {
    const title = `Jigsaw options ${Date.now()}`;
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId: uniqueTestDocId(testInfo, 'missing-jigsaw'),
    });

    const modal = page.getByTestId('document-manager-modal');
    await expect(modal).toBeVisible();
    await expect(page.getByTestId('jigsaw-panel')).toHaveCount(0);

    await createDocument(page, title, {pieceCount: '30'});
    await expect(page.getByTestId('jigsaw-panel')).toHaveCount(0);
    await openDocument(page, title);
    await expect(page.getByText(/30 piece .*hue puzzle/)).toBeVisible();
});

test('supports sub-board open-by-default, pan, zoom, reset, and width cap', async ({page}, testInfo) => {
    const title = `Jigsaw sub-board nav ${Date.now()}`;
    const docId = uniqueTestDocId(testInfo, 'jigsaw-sub-board-nav');
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId,
    });
    await createDocument(page, title);
    await openDocument(page, title);

    const viewport = page.getByTestId('jigsaw-viewport');
    const mainCanvas = page.getByTestId('jigsaw-canvas');
    await page.getByRole('button', {name: 'New sub-board'}).click();

    const subBoardPanel = page.locator('.jigsawSubBoardPanel').first();
    const subBoardSurface = subBoardPanel.locator('.jigsawSubBoardSurface');
    const subBoardCanvas = subBoardPanel.locator('.jigsawSubBoardCanvas');
    await expect(subBoardPanel).toBeVisible();
    await expect(subBoardCanvas).toBeVisible();
    await expectNearPlacement(subBoardPanel, viewport, 'bottom-left');
    await expect(subBoardPanel.getByRole('button', {name: 'Sub-board placement'})).toHaveCount(0);
    await expect.poll(() => inlineTransform(subBoardCanvas)).toBe('translate(0px, 0px) scale(0.55)');
    await expect(subBoardPanel.getByRole('button', {name: 'Zoom out sub-board'})).toHaveCount(0);
    await expect(subBoardPanel.getByRole('button', {name: 'Zoom in sub-board'})).toHaveCount(0);
    await expect
        .poll(async () => Math.ceil((await subBoardPanel.boundingBox())?.width ?? 0))
        .toBeLessThanOrEqual(801);
    const initialSubBoardBox = await requireBoundingBox(subBoardPanel);
    await dragSubBoardResizeHandle(page, subBoardPanel, {x: 96, y: -48});
    await expect
        .poll(async () => Math.round((await subBoardPanel.boundingBox())?.width ?? 0))
        .toBeGreaterThan(Math.round(initialSubBoardBox.width) + 40);
    await expect
        .poll(async () => Math.round((await subBoardPanel.boundingBox())?.height ?? 0))
        .toBeGreaterThan(Math.round(initialSubBoardBox.height) + 24);
    const expandedSubBoardBox = await requireBoundingBox(subBoardPanel);
    await dragSubBoardResizeHandle(page, subBoardPanel, {x: -42, y: 24});
    await expect
        .poll(async () => Math.round((await subBoardPanel.boundingBox())?.width ?? 0))
        .toBeLessThan(Math.round(expandedSubBoardBox.width) - 16);
    await expect
        .poll(async () => Math.round((await subBoardPanel.boundingBox())?.height ?? 0))
        .toBeLessThan(Math.round(expandedSubBoardBox.height) - 8);
    const resizedBottomLeftBox = await requireBoundingBox(subBoardPanel);
    expect(resizedBottomLeftBox.width).toBeGreaterThanOrEqual(280);
    expect(resizedBottomLeftBox.height).toBeGreaterThanOrEqual(140);

    await subBoardPanel.getByRole('button', {name: 'Close sub-board'}).click();
    const bottomLeftPill = page.locator('.jigsawSubBoardPill').first();
    await expect(bottomLeftPill).toBeVisible();
    await expect(page.locator('.jigsawSubBoardPanel')).toHaveCount(0);
    await expectNearPlacement(bottomLeftPill, viewport, 'bottom-left');
    await bottomLeftPill.click();
    await expect(subBoardPanel).toBeVisible();
    const reopenedBottomLeftBox = await requireBoundingBox(subBoardPanel);
    expect(Math.abs(reopenedBottomLeftBox.width - resizedBottomLeftBox.width)).toBeLessThanOrEqual(3);
    expect(Math.abs(reopenedBottomLeftBox.height - resizedBottomLeftBox.height)).toBeLessThanOrEqual(3);

    const pieceInfo = await firstHitTestableUnplacedPiece(page);
    expect(pieceInfo).toBeTruthy();
    const surfaceBox = await subBoardSurface.boundingBox();
    expect(surfaceBox).toBeTruthy();
    await page.mouse.move(pieceInfo!.center.x, pieceInfo!.center.y);
    await page.mouse.down();
    await page.mouse.move(surfaceBox!.x + surfaceBox!.width / 2, surfaceBox!.y + surfaceBox!.height / 2, {steps: 8});
    await page.mouse.up();
    await expect(subBoardSurface.locator(`.jigsawPiece[data-piece="${pieceInfo!.piece}"]`)).toHaveCount(1);

    const beforePinch = await inlineTransform(subBoardCanvas);
    await pinchZoomSurface(subBoardSurface);
    await expect.poll(() => inlineTransform(subBoardCanvas)).not.toBe(beforePinch);

    const beforePan = await inlineTransform(subBoardCanvas);
    await page.mouse.move(surfaceBox!.x + 16, surfaceBox!.y + 16);
    await page.mouse.down();
    await page.mouse.move(surfaceBox!.x + 58, surfaceBox!.y + 44, {steps: 6});
    await page.mouse.up();
    await expect.poll(() => inlineTransform(subBoardCanvas)).not.toBe(beforePan);

    await subBoardPanel.getByRole('button', {name: 'Reset sub-board view'}).click();
    await expect.poll(() => inlineTransform(subBoardCanvas)).toBe('translate(0px, 0px) scale(0.55)');

    const beforeCommandWheelSubBoard = await inlineTransform(subBoardCanvas);
    const beforeCommandWheelMain = await inlineTransform(mainCanvas);
    await commandWheelSurface(subBoardSurface);
    await expect.poll(() => inlineTransform(subBoardCanvas)).not.toBe(beforeCommandWheelSubBoard);
    await expect.poll(() => inlineTransform(mainCanvas)).toBe(beforeCommandWheelMain);

    const beforeWheelSubBoard = await inlineTransform(subBoardCanvas);
    const beforeWheelMain = await inlineTransform(mainCanvas);
    await page.mouse.move(surfaceBox!.x + surfaceBox!.width / 2, surfaceBox!.y + surfaceBox!.height / 2);
    const initialScrollY = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(36, 24);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(initialScrollY);
    await expect.poll(() => inlineTransform(subBoardCanvas)).not.toBe(beforeWheelSubBoard);
    await expect.poll(() => inlineTransform(mainCanvas)).toBe(beforeWheelMain);
    await expect(viewport).toHaveCSS('overflow', 'hidden');

    await dragSubBoardToSnap(page, subBoardPanel, viewport, 'top-right');
    await expectNearPlacement(subBoardPanel, viewport, 'top-right');
    const topRightBeforeResize = await requireBoundingBox(subBoardPanel);
    await dragSubBoardResizeHandle(page, subBoardPanel, {x: -72, y: 44});
    await expect
        .poll(async () => Math.round((await subBoardPanel.boundingBox())?.width ?? 0))
        .toBeGreaterThan(Math.round(topRightBeforeResize.width) + 32);
    await expect
        .poll(async () => Math.round((await subBoardPanel.boundingBox())?.height ?? 0))
        .toBeGreaterThan(Math.round(topRightBeforeResize.height) + 20);
    await expectNearPlacement(subBoardPanel, viewport, 'top-right');
    const persistedTopRightBox = await requireBoundingBox(subBoardPanel);

    await page.reload();
    await expect(page.getByTestId('jigsaw-panel')).toBeVisible();
    const reloadedViewport = page.getByTestId('jigsaw-viewport');
    const reloadedPanel = page.locator('.jigsawSubBoardPanel').first();
    await expect(reloadedPanel).toBeVisible();
    await expectNearPlacement(reloadedPanel, reloadedViewport, 'top-right');
    const reloadedTopRightBox = await requireBoundingBox(reloadedPanel);
    expect(Math.abs(reloadedTopRightBox.width - persistedTopRightBox.width)).toBeLessThanOrEqual(3);
    expect(Math.abs(reloadedTopRightBox.height - persistedTopRightBox.height)).toBeLessThanOrEqual(3);
    await expect(
        reloadedPanel.locator(`.jigsawSubBoardSurface .jigsawPiece[data-piece="${pieceInfo!.piece}"]`),
    ).toHaveCount(1);

    await reloadedPanel.getByRole('button', {name: 'Close sub-board'}).click();
    const topRightPill = page.locator('.jigsawSubBoardPill').first();
    await expect(topRightPill).toBeVisible();
    await expect(page.locator('.jigsawSubBoardPanel')).toHaveCount(0);
    await expectNearPlacement(topRightPill, reloadedViewport, 'top-right');

    await page.reload();
    await expect(page.getByTestId('jigsaw-panel')).toBeVisible();
    const persistedPill = page.locator('.jigsawSubBoardPill').first();
    await expect(persistedPill).toBeVisible();
    await expect(page.locator('.jigsawSubBoardPanel')).toHaveCount(0);
    await expectNearPlacement(persistedPill, page.getByTestId('jigsaw-viewport'), 'top-right');
    await dragSubBoardToSnap(page, persistedPill, page.getByTestId('jigsaw-viewport'), 'bottom-left');
    await expectNearPlacement(persistedPill, page.getByTestId('jigsaw-viewport'), 'bottom-left');
    await persistedPill.click();
    await expect(page.locator('.jigsawSubBoardPanel')).toHaveCount(1);
    await expectNearPlacement(page.locator('.jigsawSubBoardPanel').first(), page.getByTestId('jigsaw-viewport'), 'bottom-left');

    await page.getByRole('button', {name: 'New sub-board'}).click();
    const panels = page.locator('.jigsawSubBoardPanel');
    await expect(panels).toHaveCount(2);
    const secondPanel = panels.nth(1);
    await expect(secondPanel).toBeVisible();
    const firstPanelBox = await panels.nth(0).boundingBox();
    const secondPanelBox = await secondPanel.boundingBox();
    expect(firstPanelBox).toBeTruthy();
    expect(secondPanelBox).toBeTruthy();
    expect(Math.hypot(firstPanelBox!.x - secondPanelBox!.x, firstPanelBox!.y - secondPanelBox!.y)).toBeGreaterThan(24);
});

test('clamps open sub-board dimensions to the jigsaw viewport', async ({page}, testInfo) => {
    const title = `Jigsaw sub-board clamp ${Date.now()}`;
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId: uniqueTestDocId(testInfo, 'jigsaw-sub-board-clamp'),
    });
    await createDocument(page, title);
    await openDocument(page, title);

    const viewport = page.getByTestId('jigsaw-viewport');
    await page.getByRole('button', {name: 'New sub-board'}).click();

    const subBoardPanel = page.locator('.jigsawSubBoardPanel').first();
    await expect(subBoardPanel).toBeVisible();
    await dragSubBoardResizeHandle(page, subBoardPanel, {x: 1200, y: -520});
    await expectInsideViewport(subBoardPanel, viewport);
    const expandedBox = await requireBoundingBox(subBoardPanel);

    await page.setViewportSize({width: 520, height: 620});
    await expectInsideViewport(subBoardPanel, viewport);
    const shrunkenBox = await requireBoundingBox(subBoardPanel);
    expect(shrunkenBox.width).toBeLessThan(expandedBox.width);

    await dragSubBoardToSnap(page, subBoardPanel, viewport, 'top-right');
    await dragSubBoardResizeHandle(page, subBoardPanel, {x: -900, y: 500});
    await expectInsideViewport(subBoardPanel, viewport);
});

test('doubletaps and command-clicks main-board pieces into an open sub-board without overlap', async ({page}, testInfo) => {
    const title = `Jigsaw sub-board jump ${Date.now()}`;
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId: uniqueTestDocId(testInfo, 'jigsaw-sub-board-jump'),
    });
    await createDocument(page, title);
    await openDocument(page, title);

    await page.getByRole('button', {name: 'New sub-board'}).click();
    const subBoardSurface = page.locator('.jigsawSubBoardPanel').first().locator('.jigsawSubBoardSurface');
    await expect(subBoardSurface).toBeVisible();

    const firstPiece = await firstHitTestableUnplacedPiece(page);
    expect(firstPiece).toBeTruthy();
    await doubleTapPoint(page, firstPiece!.center);
    await expect(page.locator('.jigsawPieceJump[data-jump-target="subBoard"]')).toHaveCount(1);
    const firstSubBoardPiece = subBoardSurface.locator(`.jigsawPiece[data-piece="${firstPiece!.piece}"]`);
    await expect(firstSubBoardPiece).toHaveCount(1);

    const secondPiece = await firstHitTestableUnplacedPiece(page);
    expect(secondPiece).toBeTruthy();
    await doubleTapPoint(page, secondPiece!.center);
    const secondSubBoardPiece = subBoardSurface.locator(`.jigsawPiece[data-piece="${secondPiece!.piece}"]`);
    await expect(secondSubBoardPiece).toHaveCount(1);

    const touchPiece = await firstHitTestableUnplacedPiece(page);
    expect(touchPiece).toBeTruthy();
    await doubleTapTouchPoint(page, touchPiece!.center);
    const touchSubBoardPiece = subBoardSurface.locator(`.jigsawPiece[data-piece="${touchPiece!.piece}"]`);
    await expect(touchSubBoardPiece).toHaveCount(1);

    const thirdPiece = await firstHitTestableUnplacedPiece(page);
    expect(thirdPiece).toBeTruthy();
    await commandClickPoint(page, thirdPiece!.center);
    const thirdSubBoardPiece = subBoardSurface.locator(`.jigsawPiece[data-piece="${thirdPiece!.piece}"]`);
    await expect(thirdSubBoardPiece).toHaveCount(1);

    const firstBox = await requireBoundingBox(firstSubBoardPiece);
    const secondBox = await requireBoundingBox(secondSubBoardPiece);
    const thirdBox = await requireBoundingBox(thirdSubBoardPiece);
    expect(boxesOverlap(firstBox, secondBox)).toBe(false);
    expect(boxesOverlap(firstBox, thirdBox)).toBe(false);
    expect(boxesOverlap(secondBox, thirdBox)).toBe(false);
    await expect(page.locator(`.jigsawCanvas > .jigsawPiece.unplaced[data-piece="${firstPiece!.piece}"]`)).toHaveCount(0);
    await expect(page.locator(`.jigsawCanvas > .jigsawPiece.unplaced[data-piece="${secondPiece!.piece}"]`)).toHaveCount(0);
    await expect(page.locator(`.jigsawCanvas > .jigsawPiece.unplaced[data-piece="${thirdPiece!.piece}"]`)).toHaveCount(0);
});

test('doubletap sends a main-board piece to the visually nearest open sub-board', async ({page}, testInfo) => {
    const title = `Jigsaw nearest sub-board jump ${Date.now()}`;
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId: uniqueTestDocId(testInfo, 'jigsaw-sub-board-nearest-jump'),
    });
    await createDocument(page, title);
    await openDocument(page, title);

    await page.getByRole('button', {name: 'New sub-board'}).click();
    const firstPanel = page.locator('.jigsawSubBoardPanel').first();
    await dragSubBoardToSnap(page, firstPanel, page.getByTestId('jigsaw-viewport'), 'top-right');
    await page.getByRole('button', {name: 'New sub-board'}).click();

    const topRightPanel = page.locator('.jigsawSubBoardPanel[data-sub-board-snap="top-right"]').first();
    const bottomLeftPanel = page.locator('.jigsawSubBoardPanel[data-sub-board-snap="bottom-left"]').first();
    await expect(topRightPanel).toBeVisible();
    await expect(bottomLeftPanel).toBeVisible();
    await dragSubBoardResizeHandle(page, topRightPanel, {x: 420, y: -80});
    await dragSubBoardResizeHandle(page, bottomLeftPanel, {x: -420, y: 80});

    const topRightSurface = topRightPanel.locator('.jigsawSubBoardSurface');
    const bottomLeftSurface = bottomLeftPanel.locator('.jigsawSubBoardSurface');
    await expect(bottomLeftSurface).toBeVisible();
    await expect(topRightSurface).toBeVisible();

    const topRightBox = await requireBoundingBox(topRightSurface);
    const bottomLeftBox = await requireBoundingBox(bottomLeftSurface);
    const piece = await firstHitTestableUnplacedPiece(page);
    expect(piece).toBeTruthy();
    const topRightDistance = distanceToBox(piece!.center, topRightBox);
    const bottomLeftDistance = distanceToBox(piece!.center, bottomLeftBox);
    const expectedSurface = topRightDistance <= bottomLeftDistance ? topRightSurface : bottomLeftSurface;
    const otherSurface = topRightDistance <= bottomLeftDistance ? bottomLeftSurface : topRightSurface;
    await doubleTapPoint(page, piece!.center);

    await expect(expectedSurface.locator(`.jigsawPiece[data-piece="${piece!.piece}"]`)).toHaveCount(1);
    await expect(otherSurface.locator(`.jigsawPiece[data-piece="${piece!.piece}"]`)).toHaveCount(0);
});

test('doubletap jumps a main-board piece to the closest collapsed sub-board pill when none are open', async ({page}, testInfo) => {
    const title = `Jigsaw collapsed sub-board jump ${Date.now()}`;
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId: uniqueTestDocId(testInfo, 'jigsaw-collapsed-sub-board-jump'),
    });
    await createDocument(page, title);
    await openDocument(page, title);

    const viewport = page.getByTestId('jigsaw-viewport');
    await page.getByRole('button', {name: 'New sub-board'}).click();
    await page.locator('.jigsawSubBoardPanel').first().getByRole('button', {name: 'Close sub-board'}).click();
    await page.getByRole('button', {name: 'New sub-board'}).click();
    await page.locator('.jigsawSubBoardPanel').first().getByRole('button', {name: 'Close sub-board'}).click();

    const board1Pill = page.getByRole('button', {name: 'Open sub-board Board 1'});
    const board2Pill = page.getByRole('button', {name: 'Open sub-board Board 2'});
    await expect(board1Pill).toBeVisible();
    await expect(board2Pill).toBeVisible();
    await expect(page.locator('.jigsawSubBoardPanel')).toHaveCount(0);
    await dragSubBoardToSnap(page, board1Pill, viewport, 'top-right');
    await dragSubBoardToSnap(page, board2Pill, viewport, 'bottom-left');

    const piece = await firstHitTestableUnplacedPiece(page);
    expect(piece).toBeTruthy();
    const board1Box = await requireBoundingBox(board1Pill);
    const board2Box = await requireBoundingBox(board2Pill);
    const expectedPill = distanceToBox(piece!.center, board1Box) <= distanceToBox(piece!.center, board2Box)
        ? board1Pill
        : board2Pill;
    const otherPill = expectedPill === board1Pill ? board2Pill : board1Pill;

    await doubleTapPoint(page, piece!.center);

    await expect(page.locator('.jigsawPieceJump[data-jump-target="pill"]')).toHaveCount(1);
    await expect(page.locator('.jigsawSubBoardPanel')).toHaveCount(0);
    await expect(page.locator(`.jigsawCanvas > .jigsawPiece.unplaced[data-piece="${piece!.piece}"]`)).toHaveCount(0);
    await expect(expectedPill.locator('small')).toHaveText('1');
    await expect(otherPill.locator('small')).toHaveText('0');

    await expectedPill.click();
    const expectedPanel = page.locator('.jigsawSubBoardPanel').first();
    await expect(expectedPanel.locator(`.jigsawSubBoardSurface .jigsawPiece[data-piece="${piece!.piece}"]`)).toHaveCount(1);
    await expectedPanel.getByRole('button', {name: 'Close sub-board'}).click();

    const touchPiece = await firstHitTestableUnplacedPiece(page);
    expect(touchPiece).toBeTruthy();
    const touchBoard1Box = await requireBoundingBox(board1Pill);
    const touchBoard2Box = await requireBoundingBox(board2Pill);
    const touchExpectedPill = distanceToBox(touchPiece!.center, touchBoard1Box) <= distanceToBox(touchPiece!.center, touchBoard2Box)
        ? board1Pill
        : board2Pill;
    const touchExpectedCount = Number(await touchExpectedPill.locator('small').innerText());
    await doubleTapTouchPoint(page, touchPiece!.center);
    await expect(page.locator('.jigsawSubBoardPanel')).toHaveCount(0);
    await expect(page.locator(`.jigsawCanvas > .jigsawPiece.unplaced[data-piece="${touchPiece!.piece}"]`)).toHaveCount(0);
    await expect(touchExpectedPill.locator('small')).toHaveText(String(touchExpectedCount + 1));

    await otherPill.click();
    await expect(
        page.locator(`.jigsawSubBoardPanel .jigsawSubBoardSurface .jigsawPiece[data-piece="${piece!.piece}"]`),
    ).toHaveCount(0);
});

test('renders torus pieces through wrapped sub-canvas interactions', async ({page}, testInfo) => {
    const title = `Jigsaw torus ${Date.now()}`;
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId: uniqueTestDocId(testInfo, 'jigsaw-torus'),
    });
    await createDocument(page, title, {pieceCount: '12', surface: 'torus'});
    await openDocument(page, title);

    const viewport = page.getByTestId('jigsaw-viewport');
    const canvas = page.getByTestId('jigsaw-canvas');
    const torus = page.getByTestId('jigsaw-torus-viewport');
    const torusCanvas = page.getByTestId('jigsaw-torus-canvas');
    await expect(torus).toBeVisible();
    await expect(torusCanvas).toBeVisible();

    let pieceInfo = await firstHitTestableUnplacedPiece(page);
    expect(pieceInfo).toBeTruthy();
    const emptyOuterTransform = await canvas.evaluate((element) => getComputedStyle(element).transform);
    const emptyOuterGrid = await backgroundPosition(viewport);
    const emptySurfaceGrid = await backgroundPosition(torus);
    let torusBox = await torus.boundingBox();
    expect(torusBox).toBeTruthy();
    await page.mouse.move(torusBox!.x + torusBox!.width / 2, torusBox!.y + torusBox!.height / 2);
    await page.mouse.wheel(24, 36);
    await expect
        .poll(() => canvas.evaluate((element) => getComputedStyle(element).transform))
        .not.toBe(emptyOuterTransform);
    await expect.poll(() => backgroundPosition(viewport)).not.toBe(emptyOuterGrid);
    await expect.poll(() => backgroundPosition(torus)).toBe(emptySurfaceGrid);

    torusBox = await torus.boundingBox();
    expect(torusBox).toBeTruthy();
    pieceInfo = await firstHitTestableUnplacedPiece(page);
    expect(pieceInfo).toBeTruthy();
    await page.mouse.move(pieceInfo!.center.x, pieceInfo!.center.y);
    await page.mouse.down();
    await page.mouse.move(torusBox!.x + torusBox!.width / 2, torusBox!.y + 6, {steps: 8});
    await page.mouse.up();

    const torusCopies = torus.locator(`.jigsawPiece[data-piece="${pieceInfo!.piece}"]`);
    await expect.poll(() => torusCopies.count()).toBeGreaterThan(1);

    const shelvedPiece = await firstHitTestableUnplacedPiece(page);
    expect(shelvedPiece).toBeTruthy();
    await page.mouse.move(shelvedPiece!.center.x, shelvedPiece!.center.y);
    await page.mouse.down();
    await page.mouse.move(torusBox!.x + torusBox!.width + 42, torusBox!.y + torusBox!.height / 2, {steps: 8});
    await page.mouse.up();
    await expect(page.locator(`.jigsawCanvas > .jigsawPiece.placed[data-piece="${shelvedPiece!.piece}"]`)).toHaveCount(1);
    await expect(page.locator(`.jigsawCanvas > .jigsawPiece.unplaced[data-piece="${shelvedPiece!.piece}"]`)).toHaveCount(0);

    const unplaced = page.locator('.jigsawCanvas > .jigsawPiece.unplaced').first();
    const unplacedBefore = await unplaced.boundingBox();
    const placedBefore = await torusCopies.first().boundingBox();
    expect(unplacedBefore).toBeTruthy();
    expect(placedBefore).toBeTruthy();
    const surfaceWheelGrid = await backgroundPosition(torus);
    const surfaceWheelOuterGrid = await backgroundPosition(viewport);
    const surfaceWheelOuterTransform = await canvas.evaluate((element) => getComputedStyle(element).transform);
    await page.mouse.move(torusBox!.x + torusBox!.width * 0.5, torusBox!.y + torusBox!.height * 0.5);
    await page.mouse.wheel(0, 72);
    await expect.poll(() => backgroundPosition(torus)).not.toBe(surfaceWheelGrid);
    await expect.poll(() => backgroundPosition(viewport)).toBe(surfaceWheelOuterGrid);
    await expect
        .poll(() => canvas.evaluate((element) => getComputedStyle(element).transform))
        .toBe(surfaceWheelOuterTransform);
    await expect
        .poll(async () => {
            const after = await torusCopies.first().boundingBox();
            if (!after) return false;
            return Math.abs(after.y - placedBefore!.y) > 1;
        })
        .toBe(true);
    const unplacedAfterWheel = await unplaced.boundingBox();
    expect(unplacedAfterWheel).toBeTruthy();
    expect(Math.abs(unplacedAfterWheel!.x - unplacedBefore!.x)).toBeLessThan(1);
    expect(Math.abs(unplacedAfterWheel!.y - unplacedBefore!.y)).toBeLessThan(1);

    const unplacedBeforeDrag = await unplaced.boundingBox();
    const placedBeforeDrag = await torusCopies.first().boundingBox();
    expect(unplacedBeforeDrag).toBeTruthy();
    expect(placedBeforeDrag).toBeTruthy();
    await page.mouse.move(torusBox!.x + torusBox!.width * 0.72, torusBox!.y + torusBox!.height * 0.72);
    await page.mouse.down();
    await page.mouse.move(torusBox!.x + torusBox!.width * 0.72, torusBox!.y + torusBox!.height * 0.58, {steps: 6});
    await page.mouse.up();
    await expect
        .poll(async () => {
            const after = await torusCopies.first().boundingBox();
            if (!after) return false;
            return Math.abs(after.y - placedBeforeDrag!.y) > 1;
        })
        .toBe(true);
    const unplacedAfter = await unplaced.boundingBox();
    expect(unplacedAfter).toBeTruthy();
    expect(Math.abs(unplacedAfter!.x - unplacedBeforeDrag!.x)).toBeLessThan(1);
    expect(Math.abs(unplacedAfter!.y - unplacedBeforeDrag!.y)).toBeLessThan(1);

    const placedAfterPan = await firstHitTestableTorusPieceCopy(page, pieceInfo!.piece);
    expect(placedAfterPan).toBeTruthy();
    await page.mouse.move(placedAfterPan!.center.x, placedAfterPan!.center.y);
    await page.mouse.down();
    await page.mouse.move(torusBox!.x + torusBox!.width + 36, torusBox!.y + torusBox!.height + 36, {steps: 8});
    await page.mouse.up();

    await expect.poll(() => torusCopies.count()).toBe(0);
    const outerPlaced = page.locator(`.jigsawCanvas > .jigsawPiece.placed[data-piece="${pieceInfo!.piece}"]`);
    await expect(outerPlaced).toHaveCount(1);
    await expect(page.locator(`.jigsawCanvas > .jigsawPiece.unplaced[data-piece="${pieceInfo!.piece}"]`)).toHaveCount(0);

    const outerPlacedBox = await outerPlaced.boundingBox();
    expect(outerPlacedBox).toBeTruthy();
    await page.mouse.move(
        outerPlacedBox!.x + outerPlacedBox!.width / 2,
        outerPlacedBox!.y + outerPlacedBox!.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(torusBox!.x + torusBox!.width / 2, torusBox!.y + 8, {steps: 8});
    await page.mouse.up();

    await expect.poll(() => torusCopies.count()).toBeGreaterThan(1);
    await expect(outerPlaced).toHaveCount(0);
    await expectNoPieceHitOutsideViewport(page);
    await expect(viewport).toHaveCSS('overflow', 'hidden');
});

test('doubletaps torus surface pieces into an open sub-board', async ({page}, testInfo) => {
    const title = `Jigsaw torus sub-board jump ${Date.now()}`;
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId: uniqueTestDocId(testInfo, 'jigsaw-torus-sub-board-jump'),
    });
    await createDocument(page, title, {pieceCount: '12', surface: 'torus'});
    await openDocument(page, title);

    await page.getByRole('button', {name: 'New sub-board'}).click();
    const subBoardSurface = page.locator('.jigsawSubBoardPanel').first().locator('.jigsawSubBoardSurface');
    const torus = page.getByTestId('jigsaw-torus-viewport');
    const torusBox = await requireBoundingBox(torus);
    const pieceInfo = await firstHitTestableUnplacedPiece(page);
    expect(pieceInfo).toBeTruthy();
    await page.mouse.move(pieceInfo!.center.x, pieceInfo!.center.y);
    await page.mouse.down();
    await page.mouse.move(torusBox.x + torusBox.width / 2, torusBox.y + 6, {steps: 8});
    await page.mouse.up();
    await expect.poll(() => torus.locator(`.jigsawPiece[data-piece="${pieceInfo!.piece}"]`).count()).toBeGreaterThan(0);

    const torusPiece = await firstHitTestableTorusPieceCopy(page, pieceInfo!.piece);
    expect(torusPiece).toBeTruthy();
    await doubleTapPoint(page, torusPiece!.center);

    await expect(subBoardSurface.locator(`.jigsawPiece[data-piece="${pieceInfo!.piece}"]`)).toHaveCount(1);
    await expect(torus.locator(`.jigsawPiece[data-piece="${pieceInfo!.piece}"]`)).toHaveCount(0);
});

test('renders mobius pieces through reflected vertical surface panning', async ({page}, testInfo) => {
    const title = `Jigsaw mobius ${Date.now()}`;
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId: uniqueTestDocId(testInfo, 'jigsaw-mobius'),
    });
    await createDocument(page, title, {pieceCount: '12', surface: 'mobius'});
    await openDocument(page, title);

    await expect(page.getByText(/12 piece .*mobius .*hue puzzle/)).toBeVisible();
    const mobius = page.getByTestId('jigsaw-mobius-viewport');
    const mobiusCanvas = page.getByTestId('jigsaw-mobius-canvas');
    await expect(mobius).toBeVisible();
    await expect(mobiusCanvas).toBeVisible();

    const mobiusBox = await mobius.boundingBox();
    expect(mobiusBox).toBeTruthy();
    const pieceInfo = await firstHitTestableUnplacedPiece(page);
    expect(pieceInfo).toBeTruthy();
    await page.mouse.move(pieceInfo!.center.x, pieceInfo!.center.y);
    await page.mouse.down();
    await page.mouse.move(mobiusBox!.x + mobiusBox!.width / 2, mobiusBox!.y + mobiusBox!.height / 2, {steps: 8});
    await expect(mobius.locator(`.jigsawPiece[data-piece="${pieceInfo!.piece}"]`)).toHaveCount(0);
    await expect(page.locator(`.jigsawCanvas > .jigsawPiece.unplaced[data-piece="${pieceInfo!.piece}"]`)).toHaveCount(1);
    await page.mouse.up();

    const mobiusPiece = mobius.locator(`.jigsawPiece[data-piece="${pieceInfo!.piece}"]`).first();
    const mobiusPieceCopies = mobius.locator(`.jigsawPiece[data-piece="${pieceInfo!.piece}"]`);
    await expect(mobiusPiece).toBeVisible();
    await expect(mobiusPieceCopies).toHaveCount(1);
    const before = await mobiusPiece.boundingBox();
    expect(before).toBeTruthy();

    await page.mouse.move(mobiusBox!.x + 12, mobiusBox!.y + 12);
    await page.mouse.down();
    await page.mouse.move(mobiusBox!.x + 96, mobiusBox!.y + 12, {steps: 6});
    await page.mouse.up();
    const afterXPan = await mobiusPiece.boundingBox();
    expect(afterXPan).toBeTruthy();
    expect(Math.abs(afterXPan!.x - before!.x)).toBeLessThan(1);
    expect(Math.abs(afterXPan!.y - before!.y)).toBeLessThan(1);

    await page.mouse.move(mobiusBox!.x + 12, mobiusBox!.y + 12);
    await page.mouse.down();
    await page.mouse.move(mobiusBox!.x + 12, mobiusBox!.y + 112, {steps: 6});
    await page.mouse.up();
    await expect
        .poll(async () => {
            const afterYPan = await mobiusPiece.boundingBox();
            if (!afterYPan) return false;
            return Math.abs(afterYPan.y - before!.y) > 1;
        })
        .toBe(true);
});

test('renders one staged rectangular mobius representative and its paired mate after panning', async ({page}, testInfo) => {
    const title = `Jigsaw mobius pairs ${Date.now()}`;
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId: uniqueTestDocId(testInfo, 'jigsaw-mobius-seam'),
    });
    await createDocument(page, title, {pieceCount: '12', surface: 'mobius'});
    await openDocument(page, title);

    const mobius = page.getByTestId('jigsaw-mobius-viewport');
    await expect(mobius).toBeVisible();
    const mobiusBox = await mobius.boundingBox();
    expect(mobiusBox).toBeTruthy();

    const stagedPiece = 23;
    const pairedPiece = 8;
    await expect(mobius.locator(`.jigsawPiece[data-piece="${pairedPiece}"]`)).toHaveCount(0);

    await dragPieceToPoint(page, stagedPiece, {
        x: mobiusBox!.x + mobiusBox!.width * 0.125,
        y: mobiusBox!.y + mobiusBox!.height * (5 / 6),
    });
    await expect(mobius.locator(`.jigsawPiece[data-piece="${stagedPiece}"]`)).not.toHaveCount(0);
    await expect(primaryPieceCopy(mobius, stagedPiece)).not.toHaveAttribute('data-piece-flip-x', 'true');

    await page.mouse.move(mobiusBox!.x + 12, mobiusBox!.y + 20);
    await page.mouse.down();
    await page.mouse.move(mobiusBox!.x + 12, mobiusBox!.y + mobiusBox!.height - 20, {steps: 10});
    await page.mouse.up();

    await expect(mobius.locator(`.jigsawPiece[data-piece="${pairedPiece}"]`)).not.toHaveCount(0);
});

test('creates and opens a Voronoi jigsaw document', async ({page}, testInfo) => {
    const title = `Jigsaw Voronoi ${Date.now()}`;
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
        docId: uniqueTestDocId(testInfo, 'jigsaw-voronoi'),
    });
    await createDocument(page, title, {pieceCount: '30', boardType: 'voronoi'});
    await openDocument(page, title);

    await expect(page.getByText(/30 piece .*hue puzzle/)).toBeVisible();
    await expect(page.locator('.jigsawPiece')).toHaveCount(30);
    await expectNoPieceHitOutsideViewport(page);
});

test('opens the document manager when jigsaw has no current document', async ({page}) => {
    await openApp(page, {
        mode: 'local-first',
        appId: 'jigsaw',
    });

    await expect(page.getByTestId('document-manager-modal')).toBeVisible();
    await expect(page.getByTestId('jigsaw-panel')).toHaveCount(0);
});

async function expectNearPlacement(
    target: import('@playwright/test').Locator,
    viewport: import('@playwright/test').Locator,
    placement: 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right',
) {
    const targetBox = await target.boundingBox();
    const viewportBox = await viewport.boundingBox();
    expect(targetBox).toBeTruthy();
    expect(viewportBox).toBeTruthy();

    if (placement.startsWith('top')) {
        expect(targetBox!.y).toBeLessThanOrEqual(viewportBox!.y + 18);
    } else {
        expect(targetBox!.y + targetBox!.height).toBeGreaterThanOrEqual(
            viewportBox!.y + viewportBox!.height - 18,
        );
    }

    if (placement.endsWith('left')) {
        expect(targetBox!.x).toBeLessThanOrEqual(viewportBox!.x + 18);
    } else if (placement.endsWith('right')) {
        expect(targetBox!.x + targetBox!.width).toBeGreaterThanOrEqual(
            viewportBox!.x + viewportBox!.width - 18,
        );
    }
}

async function dragSubBoardToSnap(
    page: import('@playwright/test').Page,
    target: import('@playwright/test').Locator,
    viewport: import('@playwright/test').Locator,
    placement: 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right',
) {
    const targetBox = await requireBoundingBox(target);
    const viewportBox = await requireBoundingBox(viewport);
    const grip =
        (await target.evaluate((element) => element.classList.contains('jigsawSubBoardPill')))
            ? target
            : target.getByRole('button', {name: /^Move sub-board/});
    const gripBox = await requireBoundingBox(grip);
    const targetX = placement.endsWith('right')
        ? viewportBox.x + viewportBox.width - targetBox.width - 8
        : viewportBox.x + 8;
    const targetY = placement.startsWith('bottom')
        ? viewportBox.y + viewportBox.height - targetBox.height - 8
        : viewportBox.y + 8;
    const deltaX = targetX - targetBox.x;
    const deltaY = targetY - targetBox.y;
    await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(
        gripBox.x + gripBox.width / 2 + deltaX,
        gripBox.y + gripBox.height / 2 + deltaY,
        {steps: 10},
    );
    await page.mouse.up();
}

async function expectInsideViewport(
    target: import('@playwright/test').Locator,
    viewport: import('@playwright/test').Locator,
) {
    await expect
        .poll(async () => {
            const targetBox = await target.boundingBox();
            const viewportBox = await viewport.boundingBox();
            if (!targetBox || !viewportBox) return false;
            const tolerance = 1;
            return (
                targetBox.x >= viewportBox.x - tolerance &&
                targetBox.y >= viewportBox.y - tolerance &&
                targetBox.x + targetBox.width <= viewportBox.x + viewportBox.width + tolerance &&
                targetBox.y + targetBox.height <= viewportBox.y + viewportBox.height + tolerance
            );
        })
        .toBe(true);
}

async function requireBoundingBox(locator: import('@playwright/test').Locator) {
    const box = await locator.boundingBox();
    expect(box).toBeTruthy();
    return box!;
}

async function dragSubBoardResizeHandle(
    page: import('@playwright/test').Page,
    panel: import('@playwright/test').Locator,
    delta: {x: number; y: number},
) {
    const handle = panel.getByRole('button', {name: 'Resize sub-board'});
    const box = await requireBoundingBox(handle);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + delta.x, box.y + box.height / 2 + delta.y, {steps: 8});
    await page.mouse.up();
}

async function expectNoPieceHitOutsideViewport(page: import('@playwright/test').Page) {
    await expect
        .poll(async () =>
            page.evaluate(() => {
                const viewport = document.querySelector('[data-testid="jigsaw-viewport"]');
                if (!viewport) return false;
                const rect = viewport.getBoundingClientRect();
                const samples = [
                    {x: rect.left + rect.width / 2, y: rect.top - 8},
                    {x: rect.left - 8, y: rect.top + rect.height / 2},
                    {x: rect.right + 8, y: rect.top + rect.height / 2},
                    {x: rect.left + rect.width / 2, y: rect.bottom + 8},
                ];
                return samples.every(
                    (point) =>
                        !document
                            .elementsFromPoint(point.x, point.y)
                            .some((element) => element.classList.contains('jigsawPiece')),
                );
            }),
        )
        .toBe(true);
}

async function dragPieceToPoint(
    page: import('@playwright/test').Page,
    pieceId: number,
    point: {x: number; y: number},
) {
    const piece = page.locator(`.jigsawCanvas > .jigsawPiece[data-piece="${pieceId}"]`).first();
    const box = await piece.boundingBox();
    expect(box).toBeTruthy();
    const start = await piece.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const sampleFractions = [0.5, 0.35, 0.65, 0.2, 0.8, 0.08, 0.92];
        for (const xFraction of sampleFractions) {
            for (const yFraction of sampleFractions) {
                const x = rect.left + rect.width * xFraction;
                const y = rect.top + rect.height * yFraction;
                const top = document.elementsFromPoint(x, y)[0];
                if (top === element || (top && element.contains(top))) return {x, y};
            }
        }
        return {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
        };
    });
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(point.x, point.y, {steps: 10});
    await page.mouse.up();
}

function primaryPieceCopy(locator: import('@playwright/test').Locator, pieceId: number) {
    return locator.locator(`.jigsawPiece[data-piece="${pieceId}"]:not([aria-hidden="true"])`);
}

async function minimapPieceTransforms(minimap: import('@playwright/test').Locator) {
    return minimap.locator('svg path').evaluateAll((paths) =>
        paths.map((path) => path.getAttribute('transform') ?? ''),
    );
}

async function backgroundPosition(locator: import('@playwright/test').Locator) {
    return locator.evaluate((element) => getComputedStyle(element).backgroundPosition);
}

async function inlineTransform(locator: import('@playwright/test').Locator) {
    return locator.evaluate((element) => (element as HTMLElement).style.transform);
}

async function pinchZoomViewport(locator: import('@playwright/test').Locator) {
    await locator.evaluate((element) => {
        const viewport = element as HTMLElement;
        const rect = viewport.getBoundingClientRect();
        const centerX = rect.width / 2;
        const centerY = rect.height / 2;
        const fire = (
            type: 'pointerdown' | 'pointermove' | 'pointerup',
            pointerId: number,
            x: number,
            y: number,
            isPrimary: boolean,
        ) => {
            viewport.dispatchEvent(
                new PointerEvent(type, {
                    bubbles: true,
                    cancelable: true,
                    pointerId,
                    pointerType: 'touch',
                    isPrimary,
                    button: 0,
                    buttons: type === 'pointerup' ? 0 : 1,
                    clientX: rect.left + x,
                    clientY: rect.top + y,
                }),
            );
        };
        fire('pointerdown', 201, centerX - 32, centerY, true);
        fire('pointerdown', 202, centerX + 32, centerY, false);
        fire('pointermove', 201, centerX - 72, centerY, true);
        fire('pointermove', 202, centerX + 72, centerY, false);
        fire('pointerup', 201, centerX - 72, centerY, true);
        fire('pointerup', 202, centerX + 72, centerY, false);
    });
}

async function pinchZoomSurface(locator: import('@playwright/test').Locator) {
    await locator.evaluate((element) => {
        const surface = element as HTMLElement;
        const rect = surface.getBoundingClientRect();
        const fire = (
            type: 'pointerdown' | 'pointermove' | 'pointerup',
            pointerId: number,
            x: number,
            y: number,
            isPrimary: boolean,
        ) => {
            surface.dispatchEvent(
                new PointerEvent(type, {
                    bubbles: true,
                    cancelable: true,
                    pointerId,
                    pointerType: 'touch',
                    isPrimary,
                    button: 0,
                    buttons: type === 'pointerup' ? 0 : 1,
                    clientX: rect.left + x,
                    clientY: rect.top + y,
                }),
            );
        };
        fire('pointerdown', 101, 120, 80, true);
        fire('pointerdown', 102, 180, 80, false);
        fire('pointermove', 101, 90, 80, true);
        fire('pointermove', 102, 210, 80, false);
        fire('pointerup', 101, 90, 80, true);
        fire('pointerup', 102, 210, 80, false);
    });
}

async function commandWheelSurface(locator: import('@playwright/test').Locator) {
    await locator.evaluate((element) => {
        const surface = element as HTMLElement;
        const rect = surface.getBoundingClientRect();
        surface.dispatchEvent(
            new WheelEvent('wheel', {
                bubbles: true,
                cancelable: true,
                ctrlKey: true,
                deltaY: -120,
                clientX: rect.left + rect.width / 2,
                clientY: rect.top + rect.height / 2,
            }),
        );
    });
}

async function doubleTapPoint(
    page: import('@playwright/test').Page,
    point: {x: number; y: number},
) {
    await page.mouse.click(point.x, point.y);
    await page.waitForTimeout(60);
    await page.mouse.click(point.x, point.y);
}

async function doubleTapTouchPoint(
    page: import('@playwright/test').Page,
    point: {x: number; y: number},
) {
    await page.evaluate(async ({x, y}) => {
        const pause = () => new Promise((resolve) => window.setTimeout(resolve, 0));
        const fireTap = async (pointerId: number) => {
            const target = document.elementFromPoint(x, y);
            if (!target) throw new Error(`No element at ${x}, ${y}`);
            target.dispatchEvent(
                new PointerEvent('pointerdown', {
                    bubbles: true,
                    cancelable: true,
                    pointerId,
                    pointerType: 'touch',
                    isPrimary: true,
                    button: 0,
                    buttons: 1,
                    clientX: x,
                    clientY: y,
                }),
            );
            await pause();
            const upTarget = document.elementFromPoint(x, y) ?? target;
            upTarget.dispatchEvent(
                new PointerEvent('pointerup', {
                    bubbles: true,
                    cancelable: true,
                    pointerId,
                    pointerType: 'touch',
                    isPrimary: true,
                    button: 0,
                    buttons: 0,
                    clientX: x,
                    clientY: y,
                }),
            );
        };
        await fireTap(301);
        await new Promise((resolve) => window.setTimeout(resolve, 80));
        await fireTap(302);
    }, point);
}

async function commandClickPoint(
    page: import('@playwright/test').Page,
    point: {x: number; y: number},
) {
    await page.keyboard.down('Meta');
    try {
        await page.mouse.click(point.x, point.y);
    } finally {
        await page.keyboard.up('Meta');
    }
}

async function borderHitMismatchCount(page: import('@playwright/test').Page) {
    return page.evaluate(() => {
        return Array.from(document.querySelectorAll<SVGPathElement>('.jigsawPiece:not([aria-hidden="true"]) .jigsawPieceBorder'))
            .filter((border) => {
                const hit = border.closest('svg')?.querySelector<SVGPathElement>('.jigsawPieceHit');
                return border.getAttribute('d') !== hit?.getAttribute('d');
            }).length;
    });
}

function boxesOverlap(
    left: {x: number; y: number; width: number; height: number},
    right: {x: number; y: number; width: number; height: number},
) {
    return (
        left.x < right.x + right.width &&
        left.x + left.width > right.x &&
        left.y < right.y + right.height &&
        left.y + left.height > right.y
    );
}

function distanceToBox(
    point: {x: number; y: number},
    box: {x: number; y: number; width: number; height: number},
) {
    const left = box.x;
    const right = box.x + box.width;
    const top = box.y;
    const bottom = box.y + box.height;
    const dx = point.x < left ? left - point.x : point.x > right ? point.x - right : 0;
    const dy = point.y < top ? top - point.y : point.y > bottom ? point.y - bottom : 0;
    return Math.hypot(dx, dy);
}

async function firstHitTestablePieceLabel(page: import('@playwright/test').Page) {
    return page.evaluate(() => {
        const viewport = document.querySelector('[data-testid="jigsaw-viewport"]');
        if (!viewport) return null;
        const viewportRect = viewport.getBoundingClientRect();
        for (const piece of document.querySelectorAll<HTMLElement>('.jigsawPiece')) {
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
            const top = document.elementsFromPoint(center.x, center.y)[0];
            if (top !== piece && !piece.contains(top)) continue;
            return piece.getAttribute('aria-label');
        }
        return null;
    });
}

async function firstPieceMaskHitSample(page: import('@playwright/test').Page) {
    return page.evaluate(() => {
        const viewport = document.querySelector('[data-testid="jigsaw-viewport"]');
        if (!viewport) return null;
        const viewportRect = viewport.getBoundingClientRect();
        const sampleFractions = [0.08, 0.2, 0.35, 0.5, 0.65, 0.8, 0.92];
        for (const piece of document.querySelectorAll<HTMLElement>('.jigsawPiece:not([aria-hidden="true"])')) {
            const rect = piece.getBoundingClientRect();
            let filledHitsPiece: boolean | null = null;
            let emptyHitsPiece: boolean | null = null;
            for (const xFraction of sampleFractions) {
                for (const yFraction of sampleFractions) {
                    const x = rect.left + rect.width * xFraction;
                    const y = rect.top + rect.height * yFraction;
                    if (
                        x < viewportRect.left ||
                        x > viewportRect.right ||
                        y < viewportRect.top ||
                        y > viewportRect.bottom
                    ) {
                        continue;
                    }
                    const top = document.elementsFromPoint(x, y)[0];
                    const hitsPiece = top === piece || Boolean(top && piece.contains(top));
                    if (hitsPiece) {
                        filledHitsPiece = true;
                    } else {
                        emptyHitsPiece = false;
                    }
                    if (filledHitsPiece === true && emptyHitsPiece === false) {
                        return {filledHitsPiece, emptyHitsPiece};
                    }
                }
            }
        }
        return null;
    });
}

async function firstHitTestableUnplacedPiece(page: import('@playwright/test').Page) {
    return page.evaluate(() => {
        const viewport = document.querySelector('[data-testid="jigsaw-viewport"]');
        if (!viewport) return null;
        const viewportRect = viewport.getBoundingClientRect();
        for (const piece of document.querySelectorAll<HTMLElement>('.jigsawCanvas > .jigsawPiece.unplaced')) {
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
            const top = document.elementsFromPoint(center.x, center.y)[0];
            if (top !== piece && !piece.contains(top)) continue;
            const pieceId = Number(piece.dataset.piece);
            if (!Number.isInteger(pieceId)) continue;
            return {piece: pieceId, center};
        }
        return null;
    });
}

async function firstHitTestableTorusPieceCopy(page: import('@playwright/test').Page, pieceId: number) {
    return page.evaluate((targetPiece) => {
        const torus = document.querySelector('[data-testid="jigsaw-torus-viewport"]');
        if (!torus) return null;
        const torusRect = torus.getBoundingClientRect();
        const sampleFractions = [0.5, 0.35, 0.65, 0.2, 0.8, 0.08, 0.92];
        for (const piece of document.querySelectorAll<HTMLElement>(
            `.jigsawTorusViewport .jigsawPiece[data-piece="${targetPiece}"]`,
        )) {
            const rect = piece.getBoundingClientRect();
            for (const xFraction of sampleFractions) {
                for (const yFraction of sampleFractions) {
                    const center = {
                        x: rect.left + rect.width * xFraction,
                        y: rect.top + rect.height * yFraction,
                    };
                    if (
                        center.x < torusRect.left ||
                        center.x > torusRect.right ||
                        center.y < torusRect.top ||
                        center.y > torusRect.bottom
                    ) {
                        continue;
                    }
                    const top = document.elementsFromPoint(center.x, center.y)[0];
                    if (top !== piece && !piece.contains(top)) continue;
                    return {center};
                }
            }
        }
        return null;
    }, pieceId);
}
