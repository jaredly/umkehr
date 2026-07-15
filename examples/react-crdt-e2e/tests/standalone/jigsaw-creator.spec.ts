import {expect, test} from '@playwright/test';

test('renders and updates the jigsaw board creator at the package root', async ({page}) => {
    await page.goto('/');
    await expect(page.getByRole('heading', {name: 'Jigsaw Board Creator'})).toBeVisible();
    await expect(page.getByLabel('Jigsaw board outline preview')).toBeVisible();

    await page.getByLabel('Width').fill('900');
    await expect(page.getByLabel('Width')).toHaveValue('900');
});
