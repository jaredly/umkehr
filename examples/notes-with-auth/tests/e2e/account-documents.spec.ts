import {expect, test} from '@playwright/test';

test('magic-link account can edit and publish a synchronized document', async ({browser, page}) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
        options: {
            protocol: 'ctap2',
            transport: 'internal',
            hasResidentKey: true,
            hasUserVerification: true,
            isUserVerified: true,
            automaticPresenceSimulation: true,
        },
    });
    const email = `e2e-${Date.now()}@example.com`;
    const title = `Release notes ${Date.now()}`;
    await page.goto('/');
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', {name: 'Send magic link'}).click();
    await expect(page.getByText('Check your email for a single-use sign-in link.')).toBeVisible();

    const mailbox = await page.request.get('/api/dev/emails');
    const messages = (await mailbox.json()) as {messages: Array<{to: string; url: string}>};
    const magicLink = messages.messages.filter(message => message.to === email).at(-1)?.url;
    expect(magicLink).toBeTruthy();
    await page.goto(magicLink!);
    await page.goto('/');

    await page.getByRole('textbox', {name: 'Display name'}).fill('E2E Editor');
    await page.getByRole('button', {name: 'Continue'}).click();
    await expect(page.getByRole('heading', {name: 'Documents'})).toBeVisible();

    await page.getByRole('button', {name: 'Account'}).click();
    await page.getByLabel('Passkey name').fill('Test passkey');
    await page.getByRole('button', {name: 'Add passkey'}).click();
    await expect(page.getByText('Test passkey')).toBeVisible();
    await page.getByTitle('Sign out').click();
    await page.getByRole('button', {name: 'Use a passkey'}).click();
    await expect(page.getByRole('heading', {name: 'Documents'})).toBeVisible();

    let editorSyncWebSockets = 0;
    page.on('websocket', socket => {
        if (new URL(socket.url()).pathname === '/sync') editorSyncWebSockets += 1;
    });
    await page.getByLabel('Document title').fill(title);
    await page.getByRole('button', {name: 'Create'}).click();
    await page.getByRole('button', {name: new RegExp(title)}).click();
    await expect(page.getByText('Saved')).toBeVisible();
    await expect(page.getByText('Unable to connect to document sync.')).toHaveCount(0);
    expect(editorSyncWebSockets).toBe(1);
    await page.getByLabel('Document text').fill('Authenticated sync is working.');
    await page.getByRole('button', {name: 'Save'}).click();
    await expect(page.getByText('Saved')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Document text')).toHaveValue('Authenticated sync is working.');
    expect((await page.screenshot()).byteLength).toBeGreaterThan(10_000);

    await page.getByTitle('Back to documents').click();
    const documentId = await page.evaluate(async ({title}) => {
        const response = await fetch('/api/documents');
        const body = await response.json();
        return body.documents.find((item: {title: string}) => item.title === title).docId as string;
    }, {title});
    await page.locator('.documentRow').filter({hasText: title}).getByTitle('Manage access').click();
    const publicRead = page.getByRole('checkbox', {name: /Public read/});
    if (!(await publicRead.isChecked())) await publicRead.check();
    await expect(page.getByRole('checkbox', {name: /Public read/})).toBeChecked();
    await page.getByTitle('Close').click();
    await page.getByTitle('Sign out').click();
    await expect(page.getByRole('heading', {name: 'Sign in'})).toBeVisible();

    let documentListRequests = 0;
    let syncWebSockets = 0;
    const publicPage = await browser.newPage();
    publicPage.on('request', request => {
        if (new URL(request.url()).pathname === '/api/documents') documentListRequests += 1;
    });
    publicPage.on('websocket', socket => {
        if (new URL(socket.url()).pathname === '/sync') syncWebSockets += 1;
    });
    await publicPage.goto(`/?doc=${encodeURIComponent(documentId)}&branch=main`);
    await expect(publicPage.getByLabel('Document text')).toHaveValue('Authenticated sync is working.');
    await expect(publicPage.getByText('Read only')).toBeVisible();
    expect(documentListRequests).toBe(0);
    expect(syncWebSockets).toBe(0);
    await publicPage.close();

    const mobile = await browser.newPage({viewport: {width: 390, height: 844}});
    await mobile.goto(`/?doc=${encodeURIComponent(documentId)}&branch=main`);
    await expect(mobile.getByLabel('Document text')).toHaveValue('Authenticated sync is working.');
    expect((await mobile.screenshot()).byteLength).toBeGreaterThan(8_000);
    await mobile.close();
});
