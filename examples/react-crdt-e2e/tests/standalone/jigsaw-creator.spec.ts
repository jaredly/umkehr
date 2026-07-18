import {expect, test, type Locator} from '@playwright/test';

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
