import type {EphemeralMessage} from 'umkehr';
import {
    jigsawStrangersSocialDataType,
    jigsawStrangersSocialKind,
    type JigsawSocialMessage,
    type JigsawSocialProfile,
    type JigsawStrangersSocialData,
} from './socialTypes';

export const socialNameMaxLength = 24;
export const socialChatMaxLength = 500;
export const socialMessageMaxBytes = 2048;

export const socialColorPalette = [
    '#2563eb',
    '#16a34a',
    '#dc2626',
    '#9333ea',
    '#0891b2',
    '#ca8a04',
    '#db2777',
    '#475569',
] as const;

export function createSocialEventId(actor: string, now = Date.now()) {
    const suffix = Math.random().toString(36).slice(2, 10);
    return `${actor}:${now.toString(36)}:${suffix}`;
}

export function defaultSocialProfile(actor: string): JigsawSocialProfile {
    const suffix = actor.replace(/[^a-zA-Z0-9]/g, '').slice(-4) || '0000';
    return {
        actor,
        name: `Player ${suffix}`,
        color: colorForActor(actor),
    };
}

export function sanitizeSocialName(input: string) {
    const normalized = input.replace(/\s+/g, ' ').trim();
    return normalized.slice(0, socialNameMaxLength).trim() || 'Player';
}

export function sanitizeChatText(input: string) {
    return input.replace(/\s+$/g, '').slice(0, socialChatMaxLength);
}

export function createSocialEphemeralMessage(
    message: JigsawSocialMessage,
): EphemeralMessage<JigsawStrangersSocialData> {
    return {
        kind: jigsawStrangersSocialKind,
        id: message.id,
        actor: message.actor,
        data: {
            type: jigsawStrangersSocialDataType,
            message,
        },
        expiresAt: expiresAtFor(message),
    };
}

export function parseSocialEphemeralMessage(
    message: EphemeralMessage<unknown>,
): JigsawSocialMessage | null {
    if (message.kind !== jigsawStrangersSocialKind) return null;
    if (!isRecord(message.data) || message.data.type !== jigsawStrangersSocialDataType) return null;
    const parsed = parseJigsawSocialMessage(message.data.message);
    if (!parsed || parsed.id !== message.id || parsed.actor !== message.actor) return null;
    return parsed;
}

export function parseJigsawSocialMessage(input: unknown): JigsawSocialMessage | null {
    if (!isRecord(input)) return null;
    if (!isValidBase(input)) return null;

    if (input.kind === 'profile') {
        if (typeof input.name !== 'string' || input.name.trim().length === 0) return null;
        const name = sanitizeSocialName(input.name);
        if (name.length > socialNameMaxLength) return null;
        if (!isSocialColor(input.color)) return null;
        return {
            kind: 'profile',
            id: input.id,
            actor: input.actor,
            sentAt: input.sentAt,
            name,
            color: input.color,
        };
    }

    if (input.kind === 'presence') {
        if (input.status !== 'active' && input.status !== 'idle') return null;
        return {
            kind: 'presence',
            id: input.id,
            actor: input.actor,
            sentAt: input.sentAt,
            status: input.status,
        };
    }

    if (input.kind === 'cursor') {
        if (
            !isFiniteNumber(input.boardX) ||
            !isFiniteNumber(input.boardY) ||
            !isFiniteNumber(input.viewportX) ||
            !isFiniteNumber(input.viewportY) ||
            typeof input.dragging !== 'boolean'
        ) {
            return null;
        }
        return {
            kind: 'cursor',
            id: input.id,
            actor: input.actor,
            sentAt: input.sentAt,
            boardX: input.boardX,
            boardY: input.boardY,
            viewportX: input.viewportX,
            viewportY: input.viewportY,
            dragging: input.dragging,
        };
    }

    if (input.kind === 'chat') {
        if (typeof input.text !== 'string') return null;
        const text = sanitizeChatText(input.text).trim();
        if (!text || text.length > socialChatMaxLength) return null;
        return {
            kind: 'chat',
            id: input.id,
            actor: input.actor,
            sentAt: input.sentAt,
            text,
        };
    }

    return null;
}

export function isJigsawStrangersSocialData(input: unknown): input is JigsawStrangersSocialData {
    if (!isRecord(input) || input.type !== jigsawStrangersSocialDataType) return false;
    const parsed = parseJigsawSocialMessage(input.message);
    if (!parsed) return false;
    return encodedSize(input) <= socialMessageMaxBytes;
}

export function isFreshSocialMessage(message: JigsawSocialMessage, now = Date.now()) {
    const sent = Date.parse(message.sentAt);
    if (!Number.isFinite(sent)) return false;
    const maxAgeMs = message.kind === 'chat' ? 60 * 60_000 : 5 * 60_000;
    return sent <= now + 30_000 && now - sent <= maxAgeMs;
}

function isValidBase(input: Record<string, unknown>): input is Record<string, unknown> & {
    kind: string;
    id: string;
    actor: string;
    sentAt: string;
} {
    return (
        typeof input.kind === 'string' &&
        typeof input.id === 'string' &&
        input.id.length > 0 &&
        typeof input.actor === 'string' &&
        input.actor.length > 0 &&
        typeof input.sentAt === 'string' &&
        Number.isFinite(Date.parse(input.sentAt)) &&
        encodedSize(input) <= socialMessageMaxBytes
    );
}

function colorForActor(actor: string) {
    let hash = 0;
    for (let index = 0; index < actor.length; index += 1) {
        hash = (hash * 31 + actor.charCodeAt(index)) >>> 0;
    }
    return socialColorPalette[hash % socialColorPalette.length];
}

function isSocialColor(input: unknown): input is typeof socialColorPalette[number] {
    return typeof input === 'string' && (socialColorPalette as readonly string[]).includes(input);
}

function isFiniteNumber(input: unknown): input is number {
    return typeof input === 'number' && Number.isFinite(input);
}

function expiresAtFor(message: JigsawSocialMessage) {
    const sent = Date.parse(message.sentAt);
    if (!Number.isFinite(sent)) return undefined;
    const ttlMs = message.kind === 'chat' ? 60 * 60_000 : 30_000;
    return new Date(sent + ttlMs).toISOString();
}

function encodedSize(input: unknown) {
    try {
        return new TextEncoder().encode(JSON.stringify(input)).length;
    } catch {
        return Number.POSITIVE_INFINITY;
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
