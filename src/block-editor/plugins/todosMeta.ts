import type {HLC} from '../../block-crdt/types.js';

export type TodoBlockMeta = {type: 'todo'; checked: boolean; ts: HLC};
