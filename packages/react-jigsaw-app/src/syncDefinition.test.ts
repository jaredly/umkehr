import {describe, expect, it} from 'vitest';
import {
    JIGSAW_APP_ID,
    JIGSAW_SCHEMA_FINGERPRINT_HASH,
    JIGSAW_SCHEMA_VERSION,
    jigsawSyncDefinition,
    validateJigsawBoardArtifact,
    validateJigsawImageArtifact,
} from './syncDefinition.js';

describe('jigsaw sync definition', () => {
    it('exposes a stable server-side schema identity', () => {
        expect(jigsawSyncDefinition.id).toBe(JIGSAW_APP_ID);
        expect(jigsawSyncDefinition.schemaVersion).toBe(JIGSAW_SCHEMA_VERSION);
        expect(JIGSAW_SCHEMA_FINGERPRINT_HASH).toMatch(/^[a-f0-9]+$/);
    });

    it('rejects malformed persisted artifacts', () => {
        expect(validateJigsawBoardArtifact({id: 'board'})).toBeNull();
        expect(validateJigsawImageArtifact({id: 'image'})).toBeNull();
    });
});
