import type {HLC} from '../block-crdt/types.js';

export const CORE_PARAGRAPH_BLOCK_TYPE = 'paragraph';

export type CoreBlockMeta = {type: typeof CORE_PARAGRAPH_BLOCK_TYPE; ts: HLC};

export const coreParagraphMeta = (ts: HLC): CoreBlockMeta => ({
    type: CORE_PARAGRAPH_BLOCK_TYPE,
    ts,
});

export const isCoreBlockMeta = (meta: unknown): meta is CoreBlockMeta =>
    typeof meta === 'object' &&
    meta !== null &&
    !Array.isArray(meta) &&
    (meta as {type?: unknown}).type === CORE_PARAGRAPH_BLOCK_TYPE &&
    typeof (meta as {ts?: unknown}).ts === 'string';
