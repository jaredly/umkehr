import {describe, expect, it} from 'vitest';
import {
    bootstrapMeshPeerIds,
    markUnseenMeshBatch,
    nextKnownMeshPeers,
} from './usePeerJsMeshSync';

describe('usePeerJsMeshSync helpers', () => {
    it('merges members while ignoring self and deduping unchanged peers', () => {
        const current = [{peerId: 'peer-b', actor: 'actor-b'}];

        expect(nextKnownMeshPeers(current, {peerId: 'peer-a', actor: 'actor-a'}, 'peer-a')).toEqual({
            peers: current,
            changed: false,
        });
        expect(nextKnownMeshPeers(current, {peerId: 'peer-b', actor: 'actor-b'}, 'peer-a')).toEqual({
            peers: current,
            changed: false,
        });
        expect(nextKnownMeshPeers(current, {peerId: 'peer-c', actor: 'actor-c'}, 'peer-a')).toEqual({
            peers: [
                {peerId: 'peer-b', actor: 'actor-b'},
                {peerId: 'peer-c', actor: 'actor-c'},
            ],
            changed: true,
        });
    });

    it('updates a known peer when the peer id has a new actor', () => {
        expect(
            nextKnownMeshPeers(
                [{peerId: 'peer-b', actor: 'actor-old'}],
                {peerId: 'peer-b', actor: 'actor-new'},
                'peer-a',
            ),
        ).toEqual({
            peers: [{peerId: 'peer-b', actor: 'actor-new'}],
            changed: true,
        });
    });

    it('dedupes bootstrap peers and excludes the previous local peer id', () => {
        expect(
            bootstrapMeshPeerIds(
                [
                    {peerId: 'peer-old-local'},
                    {peerId: 'peer-b'},
                    {peerId: 'peer-b'},
                    {peerId: '  '},
                    {peerId: 'peer-c'},
                ],
                'peer-old-local',
            ),
        ).toEqual(['peer-b', 'peer-c']);
    });

    it('marks update batches once so repeats are not redelivered or rebroadcast', () => {
        const seen = new Set<string>();

        expect(markUnseenMeshBatch(seen, 'batch-1')).toBe(true);
        expect(markUnseenMeshBatch(seen, 'batch-1')).toBe(false);
        expect(markUnseenMeshBatch(seen, 'batch-2')).toBe(true);
        expect([...seen]).toEqual(['batch-1', 'batch-2']);
    });
});
