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
    await page.getByRole('button', {name: 'Sign in'}).click();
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
    await expect(page.getByRole('heading', {name: 'Documents', exact: true})).toBeVisible();

    await page.getByRole('button', {name: 'Account'}).click();
    await page.getByLabel('Passkey name').fill('Test passkey');
    await page.getByRole('button', {name: 'Add passkey'}).click();
    await expect(page.getByText('Test passkey')).toBeVisible();
    await page.getByTitle('Sign out').click();
    await page.getByRole('button', {name: 'Sign in'}).click();
    await page.getByRole('button', {name: 'Use a passkey'}).click();
    await expect(page.getByRole('heading', {name: 'Documents', exact: true})).toBeVisible();

    let editorSyncWebSockets = 0;
    page.on('websocket', socket => {
        if (new URL(socket.url()).pathname === '/sync') editorSyncWebSockets += 1;
    });
    await page.getByLabel('Document title').fill(title);
    await page.getByRole('button', {name: 'Create'}).click();
    await expect(page.getByRole('heading', {name: title})).toBeVisible();
    await expect(page.getByText('Synced')).toBeVisible();
    await expect(page.getByText('Unable to connect to document sync.')).toHaveCount(0);
    expect(editorSyncWebSockets).toBe(1);
    await page.getByLabel('Document text').fill('Authenticated sync is working.');
    await page.getByRole('button', {name: 'Save'}).click();
    await expect(page.getByText('Synced')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Document text')).toHaveValue('Authenticated sync is working.');
    expect((await page.screenshot()).byteLength).toBeGreaterThan(10_000);

    await page.getByTitle('Back to documents').click();
    const documentId = await page.evaluate(async ({title}) => {
        const response = await fetch('/api/documents');
        const body = await response.json();
        return body.documents.find((item: {title: string}) => item.title === title).docId as string;
    }, {title});
    await page.evaluate(async docId => {
        const database = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open('umkehr-notes-with-auth');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        await new Promise<void>((resolve, reject) => {
            const transaction = database.transaction('documents', 'readwrite');
            transaction.objectStore('documents').delete(docId);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
        });
    }, documentId);
    await page.reload();
    const remoteRow = page.locator('.documentRow').filter({hasText: title});
    await expect(remoteRow.getByText('Available online')).toBeVisible();
    await remoteRow.getByTitle('Download for offline use').click();
    await expect(remoteRow.getByText('downloaded')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
    await remoteRow.getByRole('button', {name: new RegExp(title)}).click();
    await expect(page.getByLabel('Document text')).toHaveValue('Authenticated sync is working.');
    await page.getByTitle('Back to documents').click();
    const downloadedRow = page.locator('.documentRow').filter({hasText: title});
    await downloadedRow.getByTitle('Document actions').click();
    await expect(downloadedRow.getByRole('menuitem', {name: 'Export backup'})).toBeVisible();
    await downloadedRow.getByTitle('Document actions').click();
    await downloadedRow.getByTitle('Manage access').click();
    const publicRead = page.getByRole('checkbox', {name: /Public read/});
    if (!(await publicRead.isChecked())) await publicRead.check();
    await expect(page.getByRole('checkbox', {name: /Public read/})).toBeChecked();
    await page.getByTitle('Close').click();
    await page.getByTitle('Sign out').click();
    await expect(page.getByRole('heading', {name: 'Documents', exact: true})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Sign in'})).toBeVisible();
    await expect(page.getByRole('button', {name: new RegExp(title)})).toHaveCount(0);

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

test('anonymous note persists locally while the backend is unavailable', async ({page}) => {
    const title = `Offline note ${Date.now()}`;
    await page.route('**/api/**', route => route.abort());
    await page.goto('/');
    await expect(page.getByRole('heading', {name: 'Documents', exact: true})).toBeVisible();

    await page.getByLabel('Document title').fill(title);
    await page.getByRole('button', {name: 'Create'}).click();
    await page.getByLabel('Document text').fill('Saved without the backend.');
    await page.getByRole('button', {name: 'Save'}).click();
    await expect(page.getByText('Saved locally - pending sync')).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('Document text')).toHaveValue('Saved without the backend.');
    await page.getByTitle('Back to documents').click();
    await expect(page.getByRole('button', {name: new RegExp(title)})).toBeVisible();
});

test('user explicitly adopts an anonymous local note after login', async ({page}) => {
    const title = `Adopted note ${Date.now()}`;
    const email = `adopt-${Date.now()}@example.com`;
    await page.goto('/');
    await page.getByLabel('Document title').fill(title);
    await page.getByRole('button', {name: 'Create'}).click();
    await page.getByLabel('Document text').fill('Created before login.');
    await page.getByRole('button', {name: 'Save'}).click();
    await page.getByTitle('Back to documents').click();

    await page.getByRole('button', {name: 'Sign in'}).click();
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', {name: 'Send magic link'}).click();
    const mailbox = await page.request.get('/api/dev/emails');
    const messages = (await mailbox.json()) as {messages: Array<{to: string; url: string}>};
    const magicLink = messages.messages.filter(message => message.to === email).at(-1)?.url;
    expect(magicLink).toBeTruthy();
    await page.goto(magicLink!);
    await page.goto('/');
    await page.getByRole('textbox', {name: 'Display name'}).fill('Adopting Editor');
    await page.getByRole('button', {name: 'Continue'}).click();

    const adoptionDialog = page.getByRole('dialog', {name: 'Sync local documents?'});
    await expect(adoptionDialog).toBeVisible();
    const localDocumentList = page.getByRole('region', {name: 'Local documents'});
    await expect(localDocumentList.getByRole('button', {name: new RegExp(title)})).toBeAttached();
    const adoption = adoptionDialog.locator('.adoptionRow').filter({hasText: title});
    await expect(adoption).toBeVisible();
    await adoption.getByRole('button', {name: 'Sync to account'}).click();
    await expect(page.getByText(`${title} was added to your account.`)).toBeVisible();
    await expect(adoption).toHaveCount(0);

    const remote = await page.evaluate(async titleToFind => {
        const response = await fetch('/api/documents');
        const body = await response.json();
        return body.documents.find((document: {title: string}) => document.title === titleToFind);
    }, title);
    expect(remote).toMatchObject({title, accessLevel: 'admin'});
    await page.getByRole('button', {name: new RegExp(title)}).click();
    await expect(page.getByLabel('Document text')).toHaveValue('Created before login.');
    await expect(page.getByText('Synced')).toBeVisible();
});

test('revoked writer retains an editable local copy with export available', async ({browser}) => {
    const owner = await browser.newPage();
    const writer = await browser.newPage();
    const stamp = Date.now();
    const ownerEmail = `owner-${stamp}@example.com`;
    const writerEmail = `writer-${stamp}@example.com`;
    const title = `Revoked note ${stamp}`;

    await magicLinkSignIn(owner, ownerEmail, 'Owner');
    await owner.getByLabel('Document title').fill(title);
    await owner.getByRole('button', {name: 'Create'}).click();
    await owner.getByLabel('Document text').fill('Shared server content.');
    await expect(owner.getByText('Unsaved')).toBeVisible();
    await owner.getByRole('button', {name: 'Save'}).click();
    await expect(owner.getByText('Synced')).toBeVisible();
    await owner.getByTitle('Back to documents').click();
    await owner.locator('.documentRow').filter({hasText: title}).getByTitle('Manage access').click();
    await owner.getByLabel('Email').fill(writerEmail);
    await owner.locator('.inviteForm').getByLabel('Access').selectOption('write');
    await owner.getByRole('button', {name: 'Invite'}).click();
    await expect(owner.getByText('Invitation sent.')).toBeVisible();

    const invitationMailbox = await owner.request.get('/api/dev/emails');
    const invitationMessages = (await invitationMailbox.json()) as {messages: Array<{to: string; url: string}>};
    const invitationUrl = invitationMessages.messages.filter(message => message.to === writerEmail).at(-1)?.url;
    expect(invitationUrl).toBeTruthy();
    await writer.goto(invitationUrl!);
    await writer.getByRole('button', {name: 'Send magic link'}).click();
    const magicMailbox = await writer.request.get('/api/dev/emails');
    const magicMessages = (await magicMailbox.json()) as {messages: Array<{to: string; url: string}>};
    const writerMagicLink = magicMessages.messages.filter(message => message.to === writerEmail).at(-1)?.url;
    expect(writerMagicLink).toBeTruthy();
    await writer.goto(writerMagicLink!);
    await writer.getByRole('textbox', {name: 'Display name'}).fill('Writer');
    await writer.getByRole('button', {name: 'Continue'}).click();
    await expect(writer.getByRole('heading', {name: 'Documents', exact: true})).toBeVisible();

    const writerRow = writer.locator('.documentRow').filter({hasText: title});
    await expect(writerRow.getByText('Available online')).toBeVisible();
    await writerRow.getByRole('button', {name: new RegExp(title)}).click();
    await expect(writer.getByLabel('Document text')).toHaveValue('Shared server content.');
    await expect(writer.getByText('Synced')).toBeVisible();

    await owner.getByTitle('Close').click();
    await owner.locator('.documentRow').filter({hasText: title}).getByTitle('Manage access').click();
    const writerGrant = owner.locator('.accessRow').filter({hasText: writerEmail});
    await writerGrant.getByTitle('Revoke access').click();
    await expect(writer.getByText('Sync disabled')).toBeVisible();

    await writer.getByLabel('Document text').fill('Retained after revocation.');
    await writer.getByRole('button', {name: 'Save'}).click();
    await writer.reload();
    await expect(writer.getByLabel('Document text')).toHaveValue('Retained after revocation.');
    await expect(writer.getByText('Sync disabled')).toBeVisible();
    await writer.getByTitle('Back to documents').click();
    const retainedRow = writer.locator('.documentRow').filter({hasText: title});
    await retainedRow.getByTitle('Document actions').click();
    const download = writer.waitForEvent('download');
    await retainedRow.getByRole('menuitem', {name: 'Export backup'}).click();
    await expect((await download).suggestedFilename()).toContain('Revoked-note');

    await owner.close();
    await writer.close();
});

async function magicLinkSignIn(page: import('@playwright/test').Page, email: string, displayName: string) {
    await page.goto('/');
    await page.getByRole('button', {name: 'Sign in'}).click();
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', {name: 'Send magic link'}).click();
    const mailbox = await page.request.get('/api/dev/emails');
    const messages = (await mailbox.json()) as {messages: Array<{to: string; url: string}>};
    const magicLink = messages.messages.filter(message => message.to === email).at(-1)?.url;
    expect(magicLink).toBeTruthy();
    await page.goto(magicLink!);
    await page.goto('/');
    await page.getByRole('textbox', {name: 'Display name'}).fill(displayName);
    await page.getByRole('button', {name: 'Continue'}).click();
    await expect(page.getByRole('heading', {name: 'Documents', exact: true})).toBeVisible();
}
