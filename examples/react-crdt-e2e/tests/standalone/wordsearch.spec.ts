import {expect, test} from '@playwright/test';

test('renders the host wordsearch experience at the package root', async ({page}) => {
    await page.goto('/');
    await expect(page.getByRole('heading', {name: 'Host Wordsearch'})).toBeVisible();
    await expect(page.getByLabel('Wordsearch peer controls')).toBeVisible();
    await expect(page.getByRole('button', {name: 'New game'})).toBeVisible();
});
