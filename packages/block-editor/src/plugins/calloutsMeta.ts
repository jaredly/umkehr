import type {HLC} from '@umkehr/block-crdt';

export type CalloutKind = 'info' | 'warning' | 'error';
export type CalloutBlockMeta = {type: 'callout'; kind: CalloutKind; ts: HLC};

export const isCalloutKind = (value: unknown): value is CalloutKind =>
    value === 'info' || value === 'warning' || value === 'error';
