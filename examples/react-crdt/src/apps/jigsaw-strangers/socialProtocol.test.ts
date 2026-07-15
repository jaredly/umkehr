import {describe, expect, it} from 'vitest';
import {
    createSocialEphemeralMessage,
    createSocialCursorId,
    defaultSocialProfile,
    isJigsawStrangersSocialData,
    parseJigsawSocialMessage,
    parseSocialEphemeralMessage,
    sanitizeChatText,
    sanitizeSocialName,
    socialColorPalette,
} from './socialProtocol';

describe('socialProtocol', () => {
    it('accepts profile, presence, cursor, and chat messages', () => {
        const sentAt = '2026-07-06T12:00:00.000Z';

        expect(
            parseJigsawSocialMessage({
                kind: 'profile',
                id: 'm1',
                actor: 'actor-a',
                sentAt,
                name: 'Alice',
                color: socialColorPalette[0],
            }),
        ).toMatchObject({kind: 'profile', name: 'Alice'});
        expect(
            parseJigsawSocialMessage({
                kind: 'presence',
                id: 'm2',
                actor: 'actor-a',
                sentAt,
                status: 'active',
            }),
        ).toMatchObject({kind: 'presence', status: 'active'});
        expect(
            parseJigsawSocialMessage({
                kind: 'cursor',
                id: 'm3',
                actor: 'actor-a',
                sentAt,
                boardX: 1,
                boardY: 2,
                viewportX: 3,
                viewportY: 4,
                subBoardId: 'sub-board-1',
                dragging: false,
            }),
        ).toMatchObject({kind: 'cursor', boardX: 1, subBoardId: 'sub-board-1'});
        expect(
            parseJigsawSocialMessage({
                kind: 'chat',
                id: 'm4',
                actor: 'actor-a',
                sentAt,
                text: 'hello',
            }),
        ).toMatchObject({kind: 'chat', text: 'hello'});
    });

    it('rejects oversized and invalid payload fields', () => {
        const sentAt = '2026-07-06T12:00:00.000Z';
        expect(
            parseJigsawSocialMessage({
                kind: 'chat',
                id: 'chat',
                actor: 'actor-a',
                sentAt,
                text: 'x'.repeat(600),
            }),
        ).toMatchObject({text: 'x'.repeat(500)});
        expect(
            parseJigsawSocialMessage({
                kind: 'profile',
                id: 'profile',
                actor: 'actor-a',
                sentAt,
                name: 'Alice',
                color: 'url(javascript:bad)',
            }),
        ).toBeNull();
        expect(
            parseJigsawSocialMessage({
                kind: 'cursor',
                id: 'cursor',
                actor: 'actor-a',
                sentAt,
                boardX: Number.POSITIVE_INFINITY,
                boardY: 0,
                viewportX: 0,
                viewportY: 0,
                dragging: false,
            }),
        ).toBeNull();
    });

    it('wraps and parses social ephemeral messages', () => {
        const message = {
            kind: 'chat' as const,
            id: 'chat-1',
            actor: 'actor-a',
            sentAt: '2026-07-06T12:00:00.000Z',
            text: 'hello',
        };
        const ephemeral = createSocialEphemeralMessage(message);

        expect(isJigsawStrangersSocialData(ephemeral.data)).toBe(true);
        expect(parseSocialEphemeralMessage(ephemeral)).toEqual(message);
        expect(parseSocialEphemeralMessage({...ephemeral, actor: 'other'})).toBeNull();
    });

    it('sanitizes defaults and user text', () => {
        expect(createSocialCursorId('actor-a')).toBe('jigsaw-cursor:actor-a');
        expect(defaultSocialProfile('actor-abcdef').name).toBe('Player cdef');
        expect(sanitizeSocialName('  A   Long   Player Name That Keeps Going  ')).toBe(
            'A Long Player Name That',
        );
        expect(sanitizeChatText('hello   \n')).toBe('hello');
    });
});
