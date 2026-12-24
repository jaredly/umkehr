import {describe, expect, it} from 'vitest';
import {
    createPrivatePresenceProbeMetadata,
    createPrivatePresenceProbeResponse,
    mergePrivatePresenceProbeResponses,
    selectPrivatePresenceProbeCandidates,
    validatePrivatePresenceProbeMetadata,
    validatePrivatePresenceProbeResponse,
} from './privatePresenceProbe';

describe('private presence probe protocol', () => {
    it('validates probe metadata for the expected document', () => {
        const metadata = createPrivatePresenceProbeMetadata({
            docId: 'game-one',
            requesterActor: 'actor-home',
        });

        expect(validatePrivatePresenceProbeMetadata(metadata, 'game-one')).toEqual(metadata);
        expect(validatePrivatePresenceProbeMetadata(metadata, 'game-two')).toBeNull();
        expect(validatePrivatePresenceProbeMetadata({...metadata, version: 2}, 'game-one')).toBeNull();
        expect(validatePrivatePresenceProbeMetadata({...metadata, requesterActor: 123}, 'game-one')).toBeNull();
    });

    it('validates probe responses and rejects malformed peer lists', () => {
        const response = createPrivatePresenceProbeResponse({
            docId: 'game-one',
            peerId: 'peer-host',
            actor: 'actor-host',
            openPeers: [
                {peerId: 'peer-guest', actor: 'actor-guest'},
                {peerId: 'peer-host', actor: 'actor-host'},
                {peerId: 'peer-guest', actor: 'actor-guest'},
            ],
        });

        expect(validatePrivatePresenceProbeResponse(response, 'game-one')).toEqual({
            ...response,
            openPeers: [{peerId: 'peer-guest', actor: 'actor-guest'}],
        });
        expect(validatePrivatePresenceProbeResponse(response, 'game-two')).toBeNull();
        expect(validatePrivatePresenceProbeResponse({...response, actor: ''}, 'game-one')).toBeNull();
        expect(
            validatePrivatePresenceProbeResponse(
                {...response, openPeers: [{peerId: 'peer-guest'}, {peerId: 12}]},
                'game-one',
            ),
        ).toBeNull();
    });

    it('selects recent unique candidates while excluding the last local peer', () => {
        expect(
            selectPrivatePresenceProbeCandidates(
                {
                    lastLocalPeerId: 'peer-local',
                    knownPeers: [
                        {peerId: 'peer-old', actor: 'actor-old', lastSeenAt: '2026-07-05T12:00:00.000Z'},
                        {peerId: 'peer-local', actor: 'actor-local', lastSeenAt: '2026-07-05T12:01:00.000Z'},
                        {peerId: 'peer-fresh', lastSeenAt: '2026-07-05T12:02:00.000Z'},
                        {
                            peerId: 'peer-old',
                            actor: 'actor-old-fresh',
                            lastSeenAt: '2026-07-05T11:00:00.000Z',
                            lastConnectedAt: '2026-07-05T12:03:00.000Z',
                        },
                        {peerId: '   ', lastSeenAt: '2026-07-05T12:04:00.000Z'},
                    ],
                },
                2,
            ),
        ).toEqual([
            {peerId: 'peer-old', actor: 'actor-old-fresh'},
            {peerId: 'peer-fresh'},
        ]);
    });

    it('counts peer ids from responders and reported open peers', () => {
        const first = createPrivatePresenceProbeResponse({
            docId: 'game-one',
            peerId: 'peer-host',
            actor: 'actor-host',
            openPeers: [
                {peerId: 'peer-guest', actor: 'actor-guest'},
                {peerId: 'peer-home', actor: 'actor-home'},
            ],
        });
        const second = createPrivatePresenceProbeResponse({
            docId: 'game-one',
            peerId: 'peer-guest',
            actor: 'actor-guest-again',
            openPeers: [{peerId: 'peer-third', actor: 'actor-third'}],
        });
        const otherGame = createPrivatePresenceProbeResponse({
            docId: 'game-two',
            peerId: 'peer-other',
            actor: 'actor-other',
            openPeers: [],
        });

        expect(
            mergePrivatePresenceProbeResponses([first, second, otherGame], {
                docId: 'game-one',
                requesterPeerId: 'peer-home',
            }),
        ).toEqual({
            activePeerCount: 3,
            peerIds: ['peer-guest', 'peer-host', 'peer-third'],
        });
    });
});
