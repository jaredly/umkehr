import {defineConfig, devices} from '@playwright/test';

const creatorPort = Number(process.env.UMKEHR_E2E_CREATOR_PORT ?? 5194);
const wordsearchPort = Number(process.env.UMKEHR_E2E_WORDSEARCH_PORT ?? 5195);
const peerPort = Number(process.env.UMKEHR_E2E_PEER_PORT ?? 9000);
const peerPath = process.env.UMKEHR_E2E_PEER_PATH ?? '/peerjs';

export default defineConfig({
    testDir: './tests/standalone',
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: 1,
    reporter: 'list',
    use: {
        ...devices['Desktop Chrome'],
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [
        {
            name: 'jigsaw-creator',
            testMatch: 'jigsaw-creator.spec.ts',
            use: {baseURL: `http://127.0.0.1:${creatorPort}`},
        },
        {
            name: 'wordsearch',
            testMatch: 'wordsearch.spec.ts',
            use: {baseURL: `http://127.0.0.1:${wordsearchPort}`},
        },
    ],
    webServer: [
        {
            command: `pnpm --filter @umkehr/app-jigsaw-creator dev --host 127.0.0.1 --port ${creatorPort}`,
            url: `http://127.0.0.1:${creatorPort}`,
            reuseExistingServer: false,
            timeout: 120_000,
        },
        {
            command: `VITE_UMKEHR_PEERJS_HOST=127.0.0.1 VITE_UMKEHR_PEERJS_PORT=${peerPort} VITE_UMKEHR_PEERJS_PATH=${peerPath} VITE_UMKEHR_PEERJS_SECURE=false VITE_UMKEHR_PEERJS_ICE_SERVERS=[] pnpm --filter @umkehr/app-wordsearch dev --host 127.0.0.1 --port ${wordsearchPort}`,
            url: `http://127.0.0.1:${wordsearchPort}`,
            reuseExistingServer: false,
            timeout: 120_000,
        },
    ],
});
