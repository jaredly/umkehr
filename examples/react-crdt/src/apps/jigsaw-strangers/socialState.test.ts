import {describe, expect, it} from 'vitest';
import {
    ageSocialState,
    applyMeshConnectionPresence,
    applySocialMessage,
    clearSocialUnread,
    createJigsawSocialState,
    socialSeenIdLimit,
} from './socialState';
import type {JigsawSocialProfile} from './socialTypes';

const localProfile: JigsawSocialProfile = {
    actor: 'local',
    name: 'Local',
    color: '#2563eb',
};

describe('socialState', () => {
    it('applies profiles and chat unread state', () => {
        let state = createJigsawSocialState(localProfile, new Date('2026-07-06T12:00:00.000Z'));
        state = applySocialMessage(
            state,
            {
                kind: 'profile',
                id: 'profile-remote',
                actor: 'remote',
                sentAt: '2026-07-06T12:00:01.000Z',
                name: 'Remote',
                color: '#16a34a',
            },
            {localActor: 'local', chatOpen: false},
        );
        state = applySocialMessage(
            state,
            {
                kind: 'chat',
                id: 'chat-remote',
                actor: 'remote',
                sentAt: '2026-07-06T12:00:02.000Z',
                text: 'hello',
            },
            {localActor: 'local', chatOpen: false},
        );

        expect(state.actors.remote.profile.name).toBe('Remote');
        expect(state.chats).toHaveLength(1);
        expect(state.unreadCount).toBe(1);
        expect(clearSocialUnread(state).unreadCount).toBe(0);
    });

    it('ignores duplicate message ids', () => {
        const message = {
            kind: 'chat' as const,
            id: 'chat-remote',
            actor: 'remote',
            sentAt: '2026-07-06T12:00:02.000Z',
            text: 'hello',
        };
        let state = createJigsawSocialState(localProfile);
        state = applySocialMessage(state, message, {localActor: 'local', chatOpen: false});
        state = applySocialMessage(state, message, {localActor: 'local', chatOpen: false});

        expect(state.chats).toHaveLength(1);
        expect(state.unreadCount).toBe(1);
    });

    it('ages actors and drops stale cursors', () => {
        let state = createJigsawSocialState(localProfile, new Date('2026-07-06T12:00:00.000Z'));
        state = applySocialMessage(
            state,
            {
                kind: 'cursor',
                id: 'cursor-remote',
                actor: 'remote',
                sentAt: '2026-07-06T12:00:00.000Z',
                boardX: 1,
                boardY: 2,
                viewportX: 3,
                viewportY: 4,
                dragging: true,
            },
            {localActor: 'local', chatOpen: true},
        );

        const aged = ageSocialState(state, new Date('2026-07-06T12:06:00.000Z'));

        expect(aged.actors.remote.status).toBe('offline');
        expect(aged.cursors.remote).toBeUndefined();
    });

    it('marks mesh-disconnected actors offline immediately and clears their cursors', () => {
        let state = createJigsawSocialState(localProfile, new Date('2026-07-06T12:00:00.000Z'));
        state = applySocialMessage(
            state,
            {
                kind: 'cursor',
                id: 'cursor-remote',
                actor: 'remote',
                sentAt: '2026-07-06T12:00:01.000Z',
                boardX: 1,
                boardY: 2,
                viewportX: 3,
                viewportY: 4,
                dragging: false,
            },
            {localActor: 'local', chatOpen: true},
        );

        const disconnected = applyMeshConnectionPresence(state, [{actor: 'remote', open: false}], {
            localActor: 'local',
            now: new Date('2026-07-06T12:00:02.000Z'),
        });

        expect(disconnected.actors.remote.status).toBe('offline');
        expect(disconnected.actors.remote.lastSeenAt).toBe('2026-07-06T12:00:02.000Z');
        expect(disconnected.cursors.remote).toBeUndefined();
    });

    it('replaces stable cursor ids and bounds ten minutes of social traffic', () => {
        const start = Date.parse('2026-07-06T12:00:00.000Z');
        let state = createJigsawSocialState(localProfile, new Date(start));
        const peers = ['remote-a', 'remote-b', 'remote-c'];

        for (let second = 0; second < 10 * 60; second++) {
            for (const actor of peers) {
                state = applySocialMessage(
                    state,
                    {
                        kind: 'cursor',
                        id: `jigsaw-cursor:${actor}`,
                        actor,
                        sentAt: new Date(start + second * 1_000).toISOString(),
                        boardX: second,
                        boardY: second,
                        viewportX: second,
                        viewportY: second,
                        dragging: false,
                    },
                    {localActor: 'local', chatOpen: true},
                );
                if (second % 25 === 0) {
                    state = applySocialMessage(
                        state,
                        {
                            kind: 'presence',
                            id: `presence:${actor}:${second}`,
                            actor,
                            sentAt: new Date(start + second * 1_000).toISOString(),
                            status: 'active',
                        },
                        {localActor: 'local', chatOpen: true},
                    );
                }
            }
            if (second % 5 === 0) {
                state = applySocialMessage(
                    state,
                    {
                        kind: 'chat',
                        id: `chat:${second}`,
                        actor: peers[second % peers.length],
                        sentAt: new Date(start + second * 1_000).toISOString(),
                        text: `message ${second}`,
                    },
                    {localActor: 'local', chatOpen: true},
                );
            }
        }

        expect(Object.keys(state.actors)).toHaveLength(peers.length + 1);
        expect(Object.keys(state.cursors)).toHaveLength(peers.length);
        expect(state.cursors['remote-a'].boardX).toBe(599);
        expect(state.chats).toHaveLength(100);
        expect(state.seenOrder.length).toBeLessThanOrEqual(socialSeenIdLimit);
        expect(Object.keys(state.seenIds)).toHaveLength(state.seenOrder.length);
    });
});
