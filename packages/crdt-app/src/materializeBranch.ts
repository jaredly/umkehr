import {
    materializeBranch,
    type BranchEvent,
    type PersistedBranch,
} from '@umkehr/branches';
import {createJsonCrdtBranchAdapter} from '@umkehr/crdt/branches';
import type {CrdtDocument, CrdtLocalHistory, CrdtUpdate} from '@umkehr/crdt';
import {createInitialCrdtHistory, type CrdtAppDefinition} from './document.js';

export type MaterializableCrdtBranch = {
    branchId: string;
    sourceBranchId?: string;
    forkEventIndex?: number;
    events: BranchEvent<CrdtUpdate>[];
};

export function materializeCrdtBranch<TState>({
    app,
    branches,
    branchId,
    throughEventIndex,
}: {
    app: CrdtAppDefinition<TState>;
    branches: Record<string, MaterializableCrdtBranch>;
    branchId: string;
    throughEventIndex?: number;
}): CrdtDocument<TState> {
    const createInitialHistory = () => createInitialCrdtHistory(app);
    const materializable = Object.fromEntries(
        Object.entries(branches).map(([id, branch]) => [
            id,
            {
                ...branch,
                history: createInitialHistory(),
                lastSeenEventIndex: 0,
            } satisfies PersistedBranch<CrdtLocalHistory<TState>, CrdtUpdate>,
        ]),
    );
    return materializeBranch({
        adapter: createJsonCrdtBranchAdapter({createInitialHistory}),
        branches: materializable,
        branchId,
        throughEventIndex,
    }).doc;
}
