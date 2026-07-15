import {defineConfig, devices} from '@playwright/test';

const appPort = Number(process.env.UMKEHR_E2E_STATIC_APP_PORT ?? 5193);
const peerPort = Number(process.env.UMKEHR_E2E_PEER_PORT ?? 9000);
const peerPath = process.env.UMKEHR_E2E_PEER_PATH ?? '/peerjs';
const peerMeshLobbyPort = Number(
    process.env.UMKEHR_E2E_PEER_MESH_LOBBY_PORT ?? process.env.UMKEHR_E2E_JIGSAW_LOBBY_PORT ?? 18888,
);

export default defineConfig({
    testDir: './tests/static',
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: 1,
    reporter: process.env.CI ? [['list'], ['html', {open: 'never'}]] : 'list',
    use: {
        baseURL: `http://127.0.0.1:${appPort}`,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        ...devices['Desktop Chrome'],
    },
    projects: [{name: 'chromium'}],
    webServer: {
        command: `pnpm --filter @umkehr/app-jigsaw-with-strangers typecheck && VITE_UMKEHR_PEERJS_HOST=127.0.0.1 VITE_UMKEHR_PEERJS_PORT=${peerPort} VITE_UMKEHR_PEERJS_PATH=${peerPath} VITE_UMKEHR_PEERJS_SECURE=false VITE_PEER_MESH_LOBBY_URL=http://127.0.0.1:${peerMeshLobbyPort}/api pnpm --filter @umkehr/app-jigsaw-with-strangers exec vite build --base ./ && pnpm --filter @umkehr/app-jigsaw-with-strangers preview --host 127.0.0.1 --port ${appPort}`,
        url: `http://127.0.0.1:${appPort}/`,
        reuseExistingServer: false,
        timeout: 180_000,
    },
});
