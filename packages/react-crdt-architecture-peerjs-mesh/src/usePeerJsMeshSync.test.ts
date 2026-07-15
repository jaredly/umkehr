import {describe, expect, it} from 'vitest';
import {
    bootstrapMeshPeerIds,
    ephemeralMeshBatchId,
    markUnseenMeshBatch,
    markUnseenRecentMeshBatch,
    nextKnownMeshPeers,
    reconcileSnapshotArtifactManifest,
    retainedUpdateCoverageCovers,
    shouldReportJoinSnapshotTimeout,
    shouldReplaceDuplicateMeshConnection,
    updatesAfterVector,
} from './usePeerJsMeshSync';

describe('usePeerJsMeshSync helpers', () => {
    it('merges members while ignoring self and deduping unchanged peers', () => {
        const current = [{peerId: 'peer-b', actor: 'actor-b'}];

        expect(nextKnownMeshPeers(current, {peerId: 'peer-a', actor: 'actor-a'}, 'peer-a')).toEqual(
            {
                peers: current,
                changed: false,
            },
        );
        expect(nextKnownMeshPeers(current, {peerId: 'peer-b', actor: 'actor-b'}, 'peer-a')).toEqual(
            {
                peers: current,
                changed: false,
            },
        );
        expect(nextKnownMeshPeers(current, {peerId: 'peer-c', actor: 'actor-c'}, 'peer-a')).toEqual(
            {
                peers: [
                    {peerId: 'peer-b', actor: 'actor-b'},
                    {peerId: 'peer-c', actor: 'actor-c'},
                ],
                changed: true,
            },
        );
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

    it('uses a stable peer-id tie-break for simultaneous duplicate connections', () => {
        expect(
            shouldReplaceDuplicateMeshConnection({
                localPeerId: 'peer-a',
                remotePeerId: 'peer-b',
                existingInitiatedLocally: true,
                nextInitiatedLocally: false,
            }),
        ).toBe(false);
        expect(
            shouldReplaceDuplicateMeshConnection({
                localPeerId: 'peer-b',
                remotePeerId: 'peer-a',
                existingInitiatedLocally: true,
                nextInitiatedLocally: false,
            }),
        ).toBe(true);
        expect(
            shouldReplaceDuplicateMeshConnection({
                localPeerId: 'peer-b',
                remotePeerId: 'peer-a',
                existingInitiatedLocally: false,
                nextInitiatedLocally: true,
            }),
        ).toBe(false);
    });

    it('marks update batches once so repeats are not redelivered or rebroadcast', () => {
        const seen = new Set<string>();

        expect(markUnseenMeshBatch(seen, 'batch-1')).toBe(true);
        expect(markUnseenMeshBatch(seen, 'batch-1')).toBe(false);
        expect(markUnseenMeshBatch(seen, 'batch-2')).toBe(true);
        expect([...seen]).toEqual(['batch-1', 'batch-2']);
    });

    it('bounds ephemeral batch replay dedupe while allowing stable ids to carry new values', () => {
        const seen = new Map<string, number>();
        const first = ephemeralMeshBatchId([
            {kind: 'cursor', id: 'cursor:a', actor: 'a', data: {x: 1}},
        ]);
        const replacement = ephemeralMeshBatchId([
            {kind: 'cursor', id: 'cursor:a', actor: 'a', data: {x: 2}},
        ]);

        expect(markUnseenRecentMeshBatch(seen, first, 0, {limit: 3, ttlMs: 100})).toBe(true);
        expect(markUnseenRecentMeshBatch(seen, first, 50, {limit: 3, ttlMs: 100})).toBe(false);
        expect(markUnseenRecentMeshBatch(seen, replacement, 50, {limit: 3, ttlMs: 100})).toBe(true);
        expect(markUnseenRecentMeshBatch(seen, 'third', 60, {limit: 3, ttlMs: 100})).toBe(true);
        expect(markUnseenRecentMeshBatch(seen, 'fourth', 70, {limit: 3, ttlMs: 100})).toBe(true);
        expect(seen.size).toBe(3);
        expect(seen.has(first)).toBe(false);
        expect(markUnseenRecentMeshBatch(seen, replacement, 151, {limit: 3, ttlMs: 100})).toBe(
            true,
        );
    });

    it('selects retained updates after a version vector', () => {
        const updates = [
            {op: 'set', path: [], value: {title: 'A'}, ts: '000000000000010:00000:left'},
            {op: 'set', path: [], value: {title: 'B'}, ts: '000000000000020:00000:right'},
        ] as any;

        expect(updatesAfterVector(updates, {left: '000000000000010:00000:left'})).toEqual([
            updates[1],
        ]);
        expect(
            updatesAfterVector(updates, {
                left: '000000000000010:00000:left',
                right: '000000000000020:00000:right',
            }),
        ).toEqual([]);
    });

    it('reconciles snapshot artifacts before initialized merges', () => {
        const board = {
            id: 'board',
            kind: 'jigsaw-board',
            version: 1,
            fingerprintHash: 'hash-board',
            data: {pieceCount: 9},
        };
        const image = {
            id: 'image',
            kind: 'jigsaw-image',
            version: 1,
            fingerprintHash: 'hash-image',
            data: {width: 320},
        };
        const manifest = [
            {id: 'board', kind: 'jigsaw-board', version: 1, fingerprintHash: 'hash-board'},
            {id: 'image', kind: 'jigsaw-image', version: 1, fingerprintHash: 'hash-image'},
        ];

        expect(reconcileSnapshotArtifactManifest(manifest, [board, image])).toEqual({
            kind: 'ready',
            artifacts: [board, image],
        });
        expect(reconcileSnapshotArtifactManifest(manifest, [board])).toEqual({
            kind: 'missing',
            missingIds: ['image'],
            requestedManifest: [manifest[1]],
        });
        expect(
            reconcileSnapshotArtifactManifest(manifest, [{...board, fingerprintHash: 'other'}]),
        ).toEqual({
            kind: 'conflict',
            artifactId: 'board',
        });
    });

    it('uses retained update coverage lower bounds without depending on local retained updates', () => {
        const from = {left: '000000000000010:00000:left'};
        const through = {
            left: '000000000000020:00000:left',
            right: '000000000000015:00000:right',
        };

        expect(retainedUpdateCoverageCovers({from, through}, from, through)).toBe(true);
        expect(retainedUpdateCoverageCovers({from, through}, {}, through)).toBe(false);
        expect(
            retainedUpdateCoverageCovers({from, through}, from, {
                ...through,
                right: '000000000000030:00000:right',
            }),
        ).toBe(false);
    });

    it('does not report a missing snapshot timeout after a valid snapshot starts artifact fetch', () => {
        expect(
            shouldReportJoinSnapshotTimeout({
                initialized: false,
                connections: [{gotSnapshot: false}],
                pendingArtifactRequestCount: 0,
            }),
        ).toBe(true);
        expect(
            shouldReportJoinSnapshotTimeout({
                initialized: false,
                connections: [{gotSnapshot: true}],
                pendingArtifactRequestCount: 1,
            }),
        ).toBe(false);
        expect(
            shouldReportJoinSnapshotTimeout({
                initialized: true,
                connections: [{gotSnapshot: false}],
                pendingArtifactRequestCount: 0,
            }),
        ).toBe(false);
    });
});
