import type {HLC} from '@umkehr/block-crdt';

export type TodoBlockMeta = {type: 'todo'; checked: boolean; ts: HLC};
