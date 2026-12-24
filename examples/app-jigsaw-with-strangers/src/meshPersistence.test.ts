import {describe, expect, it} from 'vitest';
import {
    createPrivateJigsawMeshMetadata,
    mergePrivateJigsawMeshMetadata,
} from './meshPersistence';
import {privateJigsawBootstrapPeers} from './JigsawStrangersPlaying';

describe('private jigsaw mesh metadata', () => {
    it('preserves a stable local actor and records the fresh local peer id', () => {
        const current = createPrivateJigsawMeshMetadata({
            gameId: 'game-host',
            localActor: 'actor-stable',
            lastLocalPeerId: 'peer-old',
            now: '2026-07-05T12:00:00.000Z',
        });

        const next = mergePrivateJigsawMeshMetadata(current, {
            gameId: 'game-host',
            localActor: 'actor-ignored',
            localPeerId: 'peer-fresh',
            now: '2026-07-05T12:05:00.000Z',
        });

        expect(next.localActor).toBe('actor-stable');
        expect(next.lastLocalPeerId).toBe('peer-fresh');
        expect(next.updatedAt).toBe('2026-07-05T12:05:00.000Z');
    });

    it('excludes the current local peer from known peers and bounds peer history', () => {
        const peers = Array.from({length: 12}, (_, index) => ({
            peerId: `peer-${index}`,
            actor: `actor-${index}`,
            connected: index % 2 === 0,
        }));

        const next = mergePrivateJigsawMeshMetadata(null, {
            gameId: 'game-bounds',
            localActor: 'actor-local',
            localPeerId: 'peer-3',
            knownPeers: peers,
            now: '2026-07-05T12:10:00.000Z',
        });

        expect(next.knownPeers).toHaveLength(10);
        expect(next.knownPeers.some((peer) => peer.peerId === 'peer-3')).toBe(false);
    });

    it('uses known peers as resume bootstrap hints without reusing the previous local peer id', () => {
        const metadata = createPrivateJigsawMeshMetadata({
            gameId: 'game-resume',
            localActor: 'actor-host',
            lastLocalPeerId: 'peer-old-host',
            knownPeers: [
                {peerId: 'peer-old-host', actor: 'actor-host', lastSeenAt: '2026-07-05T12:00:00.000Z'},
                {peerId: 'peer-guest', actor: 'actor-guest', lastSeenAt: '2026-07-05T12:01:00.000Z'},
                {peerId: 'peer-missing-actor', lastSeenAt: '2026-07-05T12:02:00.000Z'},
            ],
            now: '2026-07-05T12:03:00.000Z',
        });

        expect(privateJigsawBootstrapPeers(metadata)).toEqual([
            {peerId: 'peer-guest', actor: 'actor-guest'},
        ]);
    });
});
