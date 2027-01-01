import {expect, it} from 'vitest';

const packageImportTimeoutMs = 15_000;

it('imports the built Remix entry point', async () => {
    const remixPkg = await import('@umkehr/remix');

    expect(typeof remixPkg.createStateContext).toBe('function');
    expect(typeof remixPkg.createHistoryContext).toBe('function');
}, packageImportTimeoutMs);
