import {defineConfig, devices} from '@playwright/test';

const appPort = Number(process.env.UMKEHR_E2E_APP_PORT ?? 5173);
const serverPort = Number(process.env.UMKEHR_E2E_SERVER_PORT ?? 8788);
const peerPort = Number(process.env.UMKEHR_E2E_PEER_PORT ?? 9000);
const peerPath = process.env.UMKEHR_E2E_PEER_PATH ?? '/peerjs';
const peerMeshLobbyPort = Number(
    process.env.UMKEHR_E2E_PEER_MESH_LOBBY_PORT ?? process.env.UMKEHR_E2E_JIGSAW_LOBBY_PORT ?? 18888,
);

export default defineConfig({
    testDir: './tests',
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: 1,
    reporter: process.env.CI ? [['list'], ['html', {open: 'never'}]] : 'list',
    use: {
        baseURL: `http://127.0.0.1:${appPort}`,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        launchOptions: {
            args: ['--disable-features=WebRtcHideLocalIpsWithMdns'],
        },
    },
    expect: {
        timeout: 10_000,
    },
    projects: [
        {
            name: 'chromium',
            use: {...devices['Desktop Chrome']},
        },
    ],
    webServer: {
        command: `VITE_UMKEHR_SERVER_HTTP_URL=http://localhost:${serverPort} VITE_UMKEHR_PEERJS_HOST=127.0.0.1 VITE_UMKEHR_PEERJS_PORT=${peerPort} VITE_UMKEHR_PEERJS_PATH=${peerPath} VITE_UMKEHR_PEERJS_SECURE=false VITE_UMKEHR_PEERJS_ICE_SERVERS=[] VITE_PEER_MESH_LOBBY_URL=http://127.0.0.1:${peerMeshLobbyPort}/api pnpm --filter @umkehr/example-react-crdt dev --configLoader runner --host 127.0.0.1 --port ${appPort}`,
        url: `http://127.0.0.1:${appPort}`,
        reuseExistingServer: process.env.UMKEHR_E2E_REUSE_EXISTING_SERVER === '1',
        timeout: 120_000,
    },
});
