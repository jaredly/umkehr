import type {HLC} from '@umkehr/block-crdt';

export type HeadingBlockMeta = {type: 'heading'; level: 1 | 2 | 3; ts: HLC};

export const isHeadingLevel = (value: unknown): value is HeadingBlockMeta['level'] =>
    value === 1 || value === 2 || value === 3;
