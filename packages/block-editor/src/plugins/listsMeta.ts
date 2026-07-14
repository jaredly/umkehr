import type {HLC} from '@umkehr/block-crdt';

export type ListItemKind = 'ordered' | 'unordered';
export type ListItemBlockMeta = {type: 'list_item'; kind: ListItemKind; ts: HLC};

export const isListItemKind = (value: unknown): value is ListItemKind =>
    value === 'ordered' || value === 'unordered';
