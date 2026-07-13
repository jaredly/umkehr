import type {HLC} from '../../block-crdt/types.js';

export type ImagePresentationSize = 'small' | 'medium' | 'large' | 'original';

export type ImageBlockMeta = {
    type: 'image';
    attachmentId: string;
    size: ImagePresentationSize;
    ts: HLC;
};

export const isImagePresentationSize = (value: unknown): value is ImagePresentationSize =>
    value === 'small' || value === 'medium' || value === 'large' || value === 'original';
