import type {CrdtAppDefinition} from './document.js';
import {
    schemaFingerprint as createSchemaFingerprint,
    schemaFingerprintHash as createSchemaFingerprintHash,
    stableStringify,
} from '@umkehr/migration';

export function schemaFingerprint<TState>(
    app: Pick<CrdtAppDefinition<TState>, 'schema' | 'tagKey'>,
) {
    return createSchemaFingerprint(app.schema, app.tagKey);
}

export function schemaFingerprintHash<TState>(
    app: Pick<CrdtAppDefinition<TState>, 'schema' | 'tagKey'>,
) {
    return createSchemaFingerprintHash(app.schema, app.tagKey);
}

export {stableStringify};
