import {expect, test, type Locator, type Page} from '@playwright/test';

test('renders and updates the jigsaw board creator at the package root', async ({page}) => {
    await page.goto('/');
    await expect(page.getByRole('heading', {name: 'Jigsaw Board Creator'})).toBeVisible();
    await expect(page.getByLabel('Jigsaw board outline preview')).toBeVisible();

    await page.getByLabel('Width').fill('900');
    await expect(page.getByLabel('Width')).toHaveValue('900');

    const shapesAcross = page.getByLabel('Shapes across');
    const shapesDown = page.getByLabel('Shapes down');
    await expect(shapesAcross).toHaveValue('10');
    await expect(shapesDown).toHaveValue('10');

    await setRangeValue(shapesAcross, '12');
    await expect(shapesDown).toHaveValue('12');

    await setRangeValue(shapesDown, '8');
    await setRangeValue(shapesAcross, '14');
    await expect(shapesDown).toHaveValue('8');

    const tabOffset = page.getByLabel('Tab offset');
    await expect(tabOffset).toHaveValue('0');
    const centeredPaths = await previewPaths(page);

    await setRangeValue(tabOffset, '1');
    await expect.poll(async () => previewPaths(page)).not.toEqual(centeredPaths);

    const tabs = page.getByRole('checkbox', {name: 'Tabs', exact: true});
    await tabs.uncheck();
    await expect(tabOffset).toBeDisabled();
    await expect(tabOffset).toHaveValue('1');
    await tabs.check();
    await expect(tabOffset).toBeEnabled();
    await expect(tabOffset).toHaveValue('1');

    await page.getByRole('button', {name: 'Show debug'}).click();
    await expect(page.locator('[data-debug="voronoi-centers"] circle')).toHaveCount(112);
    await expect(page.locator('[data-debug="tab-circles"] circle').first()).toBeVisible();
    await page.getByRole('button', {name: 'Hide debug'}).click();
    await expect(page.locator('#jigsaw-debug')).toHaveCount(0);

    const configDownload = page.waitForEvent('download');
    await page.getByRole('button', {name: 'Download config'}).click();
    expect((await configDownload).suggestedFilename()).toBe('jigsaw-board-config.json');
});

test('keeps the tab offset control inside a mobile viewport', async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/');

    const bounds = await page.getByLabel('Tab offset').boundingBox();
    expect(bounds).toBeTruthy();
    expect(bounds?.x).toBeGreaterThanOrEqual(0);
    expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(390);
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 390);
});

async function setRangeValue(locator: Locator, value: string) {
    const target = Number(value);
    const {min, step} = await locator.evaluate((element) => {
        const input = element as HTMLInputElement;
        return {min: Number(input.min), step: Number(input.step)};
    });
    const keyPresses = Math.round((target - min) / step);

    await locator.focus();
    await locator.press('Home');
    for (let index = 0; index < keyPresses; index++) await locator.press('ArrowRight');
    await expect(locator).toHaveValue(value);
}

async function previewPaths(page: Page) {
    return page.locator('.documentJigsawPreview path').evaluateAll((paths) =>
        paths.map((path) => path.getAttribute('d')),
    );
}
