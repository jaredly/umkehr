import {expect, type Locator, type Page} from '@playwright/test';

export async function openDocumentManager(page: Page) {
    const modal = page.getByTestId('document-manager-modal');
    if ((await modal.count()) > 0) {
        await expect(modal).toBeVisible();
        return modal;
    }
    try {
        await expect(modal).toBeVisible({timeout: 500});
        return modal;
    } catch {
        // The modal is not already open or opening; use the trigger below.
    }

    const trigger = page.getByTestId('document-manager-trigger');
    if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
        await trigger.click();
    }
    await expect(modal).toBeVisible();
    return modal;
}

export async function closeDocumentManager(page: Page) {
    await page.getByRole('button', {name: 'Close documents'}).click();
    await expect(page.getByTestId('document-manager-modal')).toHaveCount(0);
}

export async function createDocument(
    page: Page,
    title: string,
    options: {
        pieceCount?: '12' | '30' | '60' | '120' | '600' | '1000';
        boardType?: 'rectangular' | 'voronoi';
        surface?: 'plane' | 'torus' | 'mobius';
    } = {},
) {
    const modal = await openDocumentManager(page);
    await modal.getByLabel('New document title').fill(title);
    if (options.pieceCount) {
        const pieceCountSelect = modal.getByLabel('Number of pieces');
        if ((await pieceCountSelect.count()) > 0) {
            await pieceCountSelect.selectOption(options.pieceCount);
        } else {
            await setRangeValue(
                modal.getByLabel('Shapes across'),
                shapesAcrossForPieceCount(options.pieceCount),
            );
            await expect(
                modal.getByText(`${Number(options.pieceCount).toLocaleString()} pieces`),
            ).toBeVisible();
        }
    }
    if (options.boardType) {
        const label = options.boardType === 'voronoi' ? 'Voronoi' : 'Rectangular';
        await modal
            .getByRole('group', {name: 'Board type'})
            .getByRole('button', {name: label})
            .click();
    }
    if (options.surface) {
        const label =
            options.surface === 'mobius'
                ? 'Mobius strip'
                : options.surface[0].toUpperCase() + options.surface.slice(1);
        await modal
            .getByRole('group', {name: 'Surface'})
            .getByRole('button', {name: label})
            .click();
    }
    await modal.getByRole('button', {name: 'New document'}).click();
    await expect(modal.getByText('Document created')).toBeVisible();
    await expect(documentRow(modal, title)).toBeVisible();
    return modal;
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
        case '12':
            return '4';
        case '30':
            return '6';
        case '60':
            return '10';
        case '120':
            return '15';
        case '600':
            return '30';
        case '1000':
            return '40';
        default:
            throw new Error(`Unsupported jigsaw smoke piece count: ${pieceCount}`);
    }
}

export async function openDocument(page: Page, title: string) {
    const modal = await openDocumentManager(page);
    await documentRow(modal, title).getByRole('button', {name: 'Open'}).click();
    await expect(page.getByTestId('document-manager-modal')).toHaveCount(0);
}

export async function openDocumentByDocId(page: Page, docId: string) {
    const modal = await openDocumentManager(page);
    await modal
        .locator(`[data-testid="document-row"][data-doc-id="${docId}"]`)
        .getByRole('button', {name: 'Open'})
        .click();
    await expect(page.getByTestId('document-manager-modal')).toHaveCount(0);
}

export async function deleteLocalDocument(page: Page, title: string) {
    const modal = await openDocumentManager(page);
    page.once('dialog', (dialog) => dialog.accept());
    await documentRow(modal, title).getByRole('button', {name: 'Delete local'}).click();
    await expect(modal.getByText('Local copy deleted')).toBeVisible();
    await expect(documentRow(modal, title)).toHaveCount(0);
}

export async function createSeedDocument(page: Page, docId: string) {
    const modal = await openDocumentManager(page);
    const row = modal.locator(`[data-testid="seed-document-row"][data-doc-id="${docId}"]`);
    await row.getByRole('button', {name: 'Create'}).click();
    await expect(modal.getByText(/Created /)).toBeVisible();
    await expect(
        modal.locator(`[data-testid="document-row"][data-doc-id="${docId}"]`),
    ).toBeVisible();
    return modal;
}

export async function exportCurrentDocument(page: Page) {
    const modal = await openDocumentManager(page);
    const downloadPromise = page.waitForEvent('download');
    await modal.getByRole('button', {name: 'Export current'}).click();
    return downloadPromise;
}

export async function importDocumentArchive(page: Page, filePath: string) {
    const modal = await openDocumentManager(page);
    await modal.getByTestId('document-archive-input').setInputFiles(filePath);
    await expect(modal.getByText('Document imported')).toBeVisible();
}

function documentRow(modal: Locator, title: string) {
    return modal.getByTestId('document-row').filter({hasText: title});
}
