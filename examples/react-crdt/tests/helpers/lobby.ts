import {expect, type TestInfo} from '@playwright/test';
import {execFile, spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const reactCrdtDir = path.resolve(testDir, '../..');
const workspaceDir = path.resolve(reactCrdtDir, '../..');
const lobbyDir = path.resolve(reactCrdtDir, '../peer-mesh-lobby');
const execFileAsync = promisify(execFile);
let peerMeshLobbyBuild: Promise<void> | null = null;

export const E2E_PEER_MESH_LOBBY_PORT = Number(
    process.env.UMKEHR_E2E_PEER_MESH_LOBBY_PORT ?? process.env.UMKEHR_E2E_JIGSAW_LOBBY_PORT ?? 18888,
);
export const E2E_PEER_MESH_LOBBY_URL = `http://127.0.0.1:${E2E_PEER_MESH_LOBBY_PORT}`;

export const E2E_JIGSAW_LOBBY_PORT = E2E_PEER_MESH_LOBBY_PORT;
export const E2E_JIGSAW_LOBBY_URL = E2E_PEER_MESH_LOBBY_URL;

export async function createTempPeerMeshLobbyDbPath(testInfo: TestInfo) {
    const dir = testInfo.outputPath('peer-mesh-lobby-db');
    await mkdir(dir, {recursive: true});
    return path.join(dir, 'peer-mesh-lobby.sqlite');
}

export const createTempLobbyDbPath = createTempPeerMeshLobbyDbPath;

export async function startPeerMeshLobby({
    dbPath,
    port = E2E_PEER_MESH_LOBBY_PORT,
}: {
    dbPath: string;
    port?: number;
}) {
    await ensurePeerMeshLobbyBuilt();
    const bunPath = resolveBunPath();
    const child = spawn(bunPath, ['run', 'src/index.ts'], {
        cwd: lobbyDir,
        env: {
            ...process.env,
            PATH: path.basename(bunPath) === bunPath
                ? process.env.PATH
                : `${path.dirname(bunPath)}${path.delimiter}${process.env.PATH ?? ''}`,
            PORT: String(port),
            PEER_MESH_LOBBY_DB: dbPath,
            PEER_MESH_LOBBY_DEV_CORS: '1',
            NODE_ENV: 'test',
        },
        stdio: 'pipe',
    });

    try {
        await waitForHealth(`http://127.0.0.1:${port}/health`);
    } catch (error) {
        child.kill();
        throw error;
    }

    return {
        url: `http://127.0.0.1:${port}`,
        async stop() {
            if (child.exitCode !== null || child.signalCode !== null) return;
            child.kill();
            await new Promise((resolve) => child.once('exit', resolve));
        },
    };
}

export const startJigsawLobby = startPeerMeshLobby;

async function ensurePeerMeshLobbyBuilt() {
    peerMeshLobbyBuild ??= execFileAsync('pnpm', ['--filter', '@umkehr/peer-mesh-lobby', 'build'], {
        cwd: workspaceDir,
        env: process.env,
    }).then(() => undefined);
    await peerMeshLobbyBuild;
}

async function waitForHealth(url: string) {
    const deadline = Date.now() + 10_000;
    let lastError: unknown;
    while (Date.now() < deadline) {
        try {
            const response = await fetch(url);
            if (response.ok) return;
        } catch (error) {
            lastError = error;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(lastError, `jigsaw lobby became healthy at ${url}`).toBeUndefined();
}

function resolveBunPath() {
    if (process.env.BUN_BIN) return process.env.BUN_BIN;
    for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
        if (!dir) continue;
        const candidate = path.join(dir, 'bun');
        if (existsSync(candidate)) return candidate;
    }
    const defaultInstall = path.join(homedir(), '.bun/bin/bun');
    if (existsSync(defaultInstall)) return defaultInstall;
    return 'bun';
}
