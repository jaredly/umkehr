import type {HLC} from '../../block-crdt/types.js';

export type PreviewMetadata = {
    title?: string;
    description?: string;
    siteName?: string;
    imageUrl?: string;
    resolvedUrl?: string;
    fetchedAt?: string;
};

export type LinkPreviewBlockMeta = {
    type: 'preview';
    url: string;
    preview: PreviewMetadata | null;
    ts: HLC;
};

export const isPreviewMetadata = (value: unknown): value is PreviewMetadata => {
    if (!isRecord(value)) return false;
    return (
        optionalString(value.title) &&
        optionalString(value.description) &&
        optionalString(value.siteName) &&
        optionalString(value.imageUrl) &&
        optionalString(value.resolvedUrl) &&
        optionalString(value.fetchedAt)
    );
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const optionalString = (value: unknown): boolean => value === undefined || typeof value === 'string';
