import {expect, test} from '@playwright/test';
import {addTodo, expectTodoVisible, login, openServerDocument, waitForSynced} from '../helpers/app';
import {createTempServerDbPath, seedServerDatabase, startServer} from '../helpers/server';

test('creates, diverges, previews, and merges server todo branches', async ({page}, testInfo) => {
    const dbPath = await createTempServerDbPath(testInfo);
    await seedServerDatabase({dbPath});
    const server = await startServer({dbPath});
    const branchName = `branch-${Date.now()}`;
    const branchTodo = `Branch todo ${Date.now()}`;

    try {
        await openServerDocument(page, {docId: 'todos-small'});
        await login(page, 'Ada');
        await waitForSynced(page);

        await page.getByLabel('New branch name').fill(branchName);
        await page.getByRole('button', {name: 'Branch'}).click();
        await expect(page.getByTestId('server-branch-button').filter({hasText: branchName})).toBeVisible();
        await waitForSynced(page);

        await page.getByTestId('server-branch-button').filter({hasText: 'main'}).click();
        await page.getByRole('button', {name: 'Use #dcfce7'}).click();
        await waitForSynced(page);
        await expect(page.getByRole('button', {name: 'Use #dcfce7'})).toHaveClass(/selected/);

        await page.getByTestId('server-branch-button').filter({hasText: branchName}).click();
        await expect(page.getByText(`On ${branchName}`)).toBeVisible();
        await addTodo(page, branchTodo);
        await waitForSynced(page);
        await expectTodoVisible(page, branchTodo);

        await page.getByTestId('server-branch-button').filter({hasText: 'main'}).click();
        await expect(page.getByText('On main')).toBeVisible();
        await expect(page.locator('.todoTitle', {hasText: branchTodo})).toHaveCount(0);

        await page.getByLabel('Merge source branch').selectOption({label: branchName});
        await expect(page.getByTestId('server-merge-panel')).toBeVisible();
        await expect(page.getByTestId('server-merge-path').first()).toBeVisible();

        await page.getByRole('button', {name: 'Accept merge'}).click();
        await waitForSynced(page);
        await expectTodoVisible(page, branchTodo);
        await expect(page.getByTestId('server-timeline-event').filter({hasText: /merge/}).last()).toBeVisible();
    } finally {
        await server.stop();
    }
});
