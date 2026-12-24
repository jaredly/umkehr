import {defineConfig} from '@playwright/test';

const appPort = Number(process.env.UMKEHR_PERF_APP_PORT ?? 5197);
process.env.UMKEHR_E2E_JIGSAW_APP_URL ??= `http://127.0.0.1:${appPort}`;
const peerPort = Number(process.env.UMKEHR_E2E_PEER_PORT ?? 9000);
const peerPath = process.env.UMKEHR_E2E_PEER_PATH ?? '/peerjs';
const lobbyPort = Number(process.env.UMKEHR_E2E_PEER_MESH_LOBBY_PORT ?? 18888);

export default defineConfig({
    testDir: './tests/performance',
    fullyParallel: false,
    forbidOnly: true,
    retries: 0,
    workers: 1,
    reporter: 'list',
    timeout: 180_000,
    use: {
        baseURL: `http://127.0.0.1:${appPort}`,
        viewport: {width: 412, height: 915},
        deviceScaleFactor: 2.625,
        hasTouch: true,
        isMobile: true,
        userAgent:
            'Mozilla/5.0 (Linux; Android 14; Pixel 7a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149 Mobile Safari/537.36',
        trace: 'off',
        screenshot: 'only-on-failure',
        launchOptions: {args: ['--disable-features=WebRtcHideLocalIpsWithMdns']},
    },
    projects: [{name: 'pixel-7a-chromium', use: {browserName: 'chromium'}}],
    outputDir: 'test-results/jigsaw-performance',
    webServer: {
        command: `VITE_UMKEHR_PEERJS_HOST=127.0.0.1 VITE_UMKEHR_PEERJS_PORT=${peerPort} VITE_UMKEHR_PEERJS_PATH=${peerPath} VITE_UMKEHR_PEERJS_SECURE=false VITE_UMKEHR_PEERJS_ICE_SERVERS=[] VITE_PEER_MESH_LOBBY_URL=http://127.0.0.1:${lobbyPort}/api pnpm --filter @umkehr/app-jigsaw-with-strangers build && pnpm --filter @umkehr/app-jigsaw-with-strangers preview --host 127.0.0.1 --port ${appPort}`,
        url: `http://127.0.0.1:${appPort}/`,
        reuseExistingServer: false,
        timeout: 180_000,
    },
});
