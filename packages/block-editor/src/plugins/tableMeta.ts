import type {Block, HLC, Lamport, TimestampedBlockMeta} from '@umkehr/block-crdt';

export type TableBlockMeta = {type: 'table'; ts: HLC};

export const isTableBlock = (meta: {type?: unknown}): meta is TableBlockMeta =>
    meta.type === 'table';

export const tableVirtualParentsForBlock = <Meta extends TimestampedBlockMeta>(_block: Block<Meta>): Lamport[] => [];
