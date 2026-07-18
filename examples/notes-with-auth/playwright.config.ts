import {defineConfig} from '@playwright/test';

const databasePath = `/tmp/umkehr-auth-playwright-${process.pid}.sqlite`;
const apiPort = 18_000 + (process.pid % 1_000);

export default defineConfig({
    testDir: './tests/e2e',
    timeout: 30_000,
    expect: {timeout: 8_000},
    use: {
        baseURL: 'http://localhost:15173',
        channel: 'chrome',
        screenshot: 'only-on-failure',
        trace: 'retain-on-failure',
    },
    reporter: [['list']],
    webServer: [
        {
            command: 'pnpm dev:e2e-server',
            url: `http://127.0.0.1:${apiPort}/health`,
            reuseExistingServer: true,
            env: {
                ...process.env,
                AUTH_DATABASE_PATH: databasePath,
                AUTH_SERVER_PORT: String(apiPort),
                AUTH_SECRET: 'local-development-secret-change-me',
                AUTH_SERVER_BASE_URL: 'http://localhost:15173',
                AUTH_TRUSTED_ORIGINS: 'http://localhost:15173',
                AUTH_RP_ID: 'localhost',
                AUTH_RP_ORIGIN: 'http://localhost:15173',
            },
        },
        {
            command: 'pnpm dev:e2e-client',
            url: 'http://localhost:15173',
            reuseExistingServer: true,
            env: {...process.env, AUTH_SERVER_PORT: String(apiPort)},
        },
    ],
});
