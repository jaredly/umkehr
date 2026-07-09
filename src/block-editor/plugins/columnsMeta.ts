import type {HLC} from '../../block-crdt/types.js';

export type ColumnsDisplayMode = 'cards' | 'blocks';
export type ColumnsBlockMeta = {type: 'columns'; display: ColumnsDisplayMode; ts: HLC};

export const isColumnsDisplayMode = (value: unknown): value is ColumnsDisplayMode =>
    value === 'cards' || value === 'blocks';

export const columnsMeta = (display: ColumnsDisplayMode, ts: HLC): ColumnsBlockMeta => ({
    type: 'columns',
    display,
    ts,
});

export const isColumnsBlock = (meta: {type?: unknown}): meta is ColumnsBlockMeta =>
    meta.type === 'columns';
