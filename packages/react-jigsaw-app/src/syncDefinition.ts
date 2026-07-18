import {schemaFingerprintHash} from '@umkehr/crdt-app';
import {
    JIGSAW_DOC_ID,
    initialJigsawState,
    initialJigsawTimestamp,
    jigsawSchema,
    validateJigsawState,
    type JigsawState,
} from './schema.js';
import {
    JIGSAW_ARTIFACT_IMAGE_REF,
    JIGSAW_BOARD_ARTIFACT_ID,
    JIGSAW_BOARD_KIND,
    JIGSAW_BOARD_VERSION,
    JIGSAW_IMAGE_ARTIFACT_ID,
    JIGSAW_IMAGE_KIND,
    JIGSAW_IMAGE_VERSION,
    isJigsawImageArtifact,
    normalizeJigsawBoardArtifact,
    type JigsawBoardArtifact,
    type JigsawImageArtifact,
} from './artifacts.js';
import {findPuzzleCatalogImage} from './catalogImages.js';

export const JIGSAW_APP_ID = 'jigsaw';
export const JIGSAW_SCHEMA_VERSION = 2;
export const JIGSAW_TAG_KEY = 'type';

export const jigsawSyncDefinition = {
    id: JIGSAW_APP_ID,
    title: 'Jigsaw',
    docId: JIGSAW_DOC_ID,
    schemaVersion: JIGSAW_SCHEMA_VERSION,
    tagKey: JIGSAW_TAG_KEY,
    schema: jigsawSchema,
    validateState: validateJigsawState,
    initialState: initialJigsawState,
    initialTimestamp: initialJigsawTimestamp,
} as const;

export const JIGSAW_SCHEMA_FINGERPRINT_HASH = schemaFingerprintHash(jigsawSyncDefinition);

export function validateJigsawBoardArtifact(input: unknown): JigsawBoardArtifact | null {
    return normalizeJigsawBoardArtifact(input);
}

export function validateJigsawImageArtifact(input: unknown): JigsawImageArtifact | null {
    return isJigsawImageArtifact(input) ? input : null;
}

export function isPersistableJigsawCatalogImageId(input: unknown): input is string {
    return typeof input === 'string' && findPuzzleCatalogImage(input) !== null;
}

export {
    JIGSAW_ARTIFACT_IMAGE_REF,
    JIGSAW_BOARD_ARTIFACT_ID,
    JIGSAW_BOARD_KIND,
    JIGSAW_BOARD_VERSION,
    JIGSAW_IMAGE_ARTIFACT_ID,
    JIGSAW_IMAGE_KIND,
    JIGSAW_IMAGE_VERSION,
};

export type {JigsawState};
