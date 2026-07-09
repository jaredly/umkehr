export const DEFAULT_KIND = 'jigsaw';

export type LobbyKindConfig = {
    kind: string;
    title: string;
    joinUrlPattern: string;
    maxPlayers: number;
    joinWindowMs: number;
    peerHeartbeatTtlMs: number;
    emptyArchiveMs: number;
    retentionMs: number;
};

export type LobbyConfig = {
    kinds: Record<string, LobbyKindConfig>;
};

export type LobbyKindSummary = {
    kind: string;
    title: string;
    joinUrlPattern: string;
};

export const DEFAULT_JOIN_WINDOW_MS = 20 * 60 * 1000;
export const DEFAULT_MAX_PLAYERS = 10;
export const DEFAULT_PEER_HEARTBEAT_TTL_MS = 60 * 1000;
export const DEFAULT_EMPTY_ARCHIVE_MS = 2 * 60 * 1000;
export const DEFAULT_RETENTION_MS = 30 * 60 * 1000;

const idPattern = /^[A-Za-z0-9._:-]+$/;

export const defaultLobbyConfig: LobbyConfig = {
    kinds: {
        [DEFAULT_KIND]: {
            kind: DEFAULT_KIND,
            title: 'Jigsaw Strangers',
            joinUrlPattern: 'https://jigsaws.example/join?game={id}',
            maxPlayers: DEFAULT_MAX_PLAYERS,
            joinWindowMs: DEFAULT_JOIN_WINDOW_MS,
            peerHeartbeatTtlMs: DEFAULT_PEER_HEARTBEAT_TTL_MS,
            emptyArchiveMs: DEFAULT_EMPTY_ARCHIVE_MS,
            retentionMs: DEFAULT_RETENTION_MS,
        },
    },
};

export function parseLobbyConfig(input: unknown): LobbyConfig {
    if (!isRecord(input)) throw new Error('Lobby config must be an object.');
    if (!isRecord(input.kinds)) throw new Error('Lobby config must include a kinds object.');
    const kinds: Record<string, LobbyKindConfig> = {};
    for (const [kind, rawConfig] of Object.entries(input.kinds)) {
        if (!isValidId(kind)) throw new Error(`Lobby kind "${kind}" must be a short id.`);
        if (!isRecord(rawConfig)) throw new Error(`Lobby kind "${kind}" must be an object.`);
        const title = validateShortString(rawConfig.title, `Lobby kind "${kind}" title`);
        const joinUrlPattern = validateJoinUrlPattern(rawConfig.joinUrlPattern, kind);
        const config: LobbyKindConfig = {
            kind,
            title,
            joinUrlPattern,
            maxPlayers: validatePositiveInteger(rawConfig.maxPlayers, `Lobby kind "${kind}" maxPlayers`, 100),
            joinWindowMs: validatePositiveInteger(rawConfig.joinWindowMs, `Lobby kind "${kind}" joinWindowMs`, 24 * 60 * 60 * 1000),
            peerHeartbeatTtlMs: validatePositiveInteger(
                rawConfig.peerHeartbeatTtlMs,
                `Lobby kind "${kind}" peerHeartbeatTtlMs`,
                10 * 60 * 1000,
            ),
            emptyArchiveMs: validatePositiveInteger(
                rawConfig.emptyArchiveMs,
                `Lobby kind "${kind}" emptyArchiveMs`,
                24 * 60 * 60 * 1000,
            ),
            retentionMs: validatePositiveInteger(
                rawConfig.retentionMs,
                `Lobby kind "${kind}" retentionMs`,
                30 * 24 * 60 * 60 * 1000,
            ),
        };
        if (rawConfig.kind !== undefined && rawConfig.kind !== kind) {
            throw new Error(`Lobby kind "${kind}" has a mismatched kind field.`);
        }
        kinds[kind] = config;
    }
    if (Object.keys(kinds).length === 0) throw new Error('Lobby config must include at least one kind.');
    return {kinds};
}

export function loadLobbyConfigFromJson(text: string): LobbyConfig {
    try {
        return parseLobbyConfig(JSON.parse(text) as unknown);
    } catch (error) {
        if (error instanceof SyntaxError) throw new Error(`Lobby config must be valid JSON: ${error.message}`);
        throw error;
    }
}

export function loadLobbyConfigFromEnvValue(input: unknown): LobbyConfig {
    if (input === undefined || input === null || input === '') return defaultLobbyConfig;
    if (typeof input === 'string') return loadLobbyConfigFromJson(input);
    return parseLobbyConfig(input);
}

export function lobbyKindSummaries(config: LobbyConfig): LobbyKindSummary[] {
    return Object.values(config.kinds)
        .map(({kind, title, joinUrlPattern}) => ({kind, title, joinUrlPattern}))
        .sort((a, b) => a.title.localeCompare(b.title) || a.kind.localeCompare(b.kind));
}

export function joinUrlForGame(kind: LobbyKindConfig, gameId: string) {
    return kind.joinUrlPattern.replace('{id}', encodeURIComponent(gameId));
}

export function isValidLobbyId(input: unknown): input is string {
    return typeof input === 'string' && input.length >= 1 && input.length <= 128 && idPattern.test(input);
}

function validateShortString(input: unknown, field: string) {
    if (typeof input !== 'string' || input.trim().length === 0 || input.length > 128) {
        throw new Error(`${field} must be a short non-empty string.`);
    }
    return input;
}

function validateJoinUrlPattern(input: unknown, kind: string) {
    const pattern = validateShortString(input, `Lobby kind "${kind}" joinUrlPattern`);
    const placeholderCount = pattern.split('{id}').length - 1;
    if (placeholderCount !== 1) {
        throw new Error(`Lobby kind "${kind}" joinUrlPattern must contain {id} exactly once.`);
    }
    try {
        new URL(pattern.replace('{id}', 'example-game'));
    } catch {
        throw new Error(`Lobby kind "${kind}" joinUrlPattern must be an absolute URL.`);
    }
    return pattern;
}

function validatePositiveInteger(input: unknown, field: string, max: number) {
    if (typeof input !== 'number' || !Number.isInteger(input) || input <= 0 || input > max) {
        throw new Error(`${field} must be a positive integer no greater than ${max}.`);
    }
    return input;
}

function isValidId(input: unknown): input is string {
    return typeof input === 'string' && input.length >= 1 && input.length <= 128 && idPattern.test(input);
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}
