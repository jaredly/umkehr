import {applyMany, compareLamportStrings, type Op} from '../block-crdt/index.js';
import type {CachedState, Lamport, TimestampedBlockMeta} from '../block-crdt/types.js';
import {lamportToString} from '../block-crdt/utils.js';
import type {RichBlockMeta} from './blockMeta.js';
import {richTextVirtualParents} from './virtualParents.js';
import {textSegments, visibleCharIdBeforeOffset} from './charUtils.js';

export const localInsertTextOps = <Meta extends TimestampedBlockMeta>(
    state: CachedState<Meta>,
    {
        actor,
        block,
        offset,
        text,
    }: {
        actor: string;
        block: Lamport;
        offset: number;
        text: string;
    },
): Array<Op<Meta>> => {
    const blockId = lamportToString(block);
    const previousCharId = visibleCharIdBeforeOffset(state, blockId, offset);
    if (offset < 0 || (offset > 0 && !previousCharId)) {
        throw new Error(`insert offset out of bounds`);
    }

    let after = block;
    if (offset > 0) {
        if (!previousCharId) throw new Error(`insert offset out of bounds`);
        after = state.state.chars[previousCharId].id;
    }
    let next = state.state.maxSeenCount + 1;
    const ops: Array<Op<Meta>> = [];

    for (const segment of textSegments(text)) {
        const id: Lamport = [next++, actor];
        ops.push({
            type: 'char',
            char: {text: segment, id, deleted: undefined, parent: {id: after, ts: ''}},
        });
        after = id;
    }

    return ops;
};

export const applyCharInsertOps = <Meta extends TimestampedBlockMeta>(
    state: CachedState<Meta>,
    ops: Array<Op<Meta>>,
): CachedState<Meta> | null => {
    if (!ops.length || !ops.every((op) => op.type === 'char')) return null;

    const chars = {...state.state.chars};
    const charContents = {...state.cache.charContents};
    let maxSeenCount = state.state.maxSeenCount;

    for (const op of ops) {
        if (op.type !== 'char') return null;
        const charId = lamportToString(op.char.id);
        const parentId = lamportToString(op.char.parent.id);
        if (chars[charId]) return null;
        if (!state.state.blocks[parentId] && !chars[parentId] && !state.cache.joinSentinels[parentId]) {
            return null;
        }

        chars[charId] = op.char;
        charContents[parentId] = insertSortedRev(charContents[parentId]?.slice() ?? [], charId);
        maxSeenCount = Math.max(maxSeenCount, op.char.id[0]);
    }

    return {
        state: {
            ...state.state,
            chars,
            maxSeenCount,
        },
        cache: {
            ...state.cache,
            charContents,
        },
    };
};

export const applyCharInsertOpsOrApplyMany = (
    state: CachedState<RichBlockMeta>,
    ops: Array<Op<RichBlockMeta>>,
): CachedState<RichBlockMeta> =>
    applyCharInsertOps(state, ops) ?? applyMany(state, ops, richTextVirtualParents(state));

const insertSortedRev = (array: string[], item: string): string[] => {
    for (let index = 0; index < array.length; index++) {
        if (compareLamportStrings(item, array[index]) > 0) {
            array.splice(index, 0, item);
            return array;
        }
    }
    array.push(item);
    return array;
};
