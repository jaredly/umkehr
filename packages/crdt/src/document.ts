import type {IJsonSchemaCollection} from '@typia/interface';
import {materialize, type LeafValues} from './materialize.js';
import {buildMeta} from './metadata.js';
import {createLeafPluginRegistry, assertRequiredLeafPlugins} from './plugins.js';
import {collectRequiredLeafPlugins} from './schema.js';
import type {CreateCrdtDocumentOptions, CrdtDocument, CrdtSchemaContext, JsonValue} from './types.js';

/** The schema a document carries, with its leaf plugins attached. Plugins are code, so they never travel. */
export function createCrdtSchemaContext<T>(
    collection: IJsonSchemaCollection<'3.1', [T]>,
    options: Pick<CreateCrdtDocumentOptions, 'schemaIndex' | 'tagKey' | 'leafPlugins'> = {},
): CrdtSchemaContext {
    const root = collection.schemas[options.schemaIndex ?? 0];
    if (!root) {
        throw new Error(
            `Cannot create CRDT document: schema index ${options.schemaIndex ?? 0} is missing.`,
        );
    }
    const leafPlugins = createLeafPluginRegistry(options.leafPlugins);
    const requiredLeafPlugins = collectRequiredLeafPlugins(root, collection.components);
    assertRequiredLeafPlugins(requiredLeafPlugins, leafPlugins);
    return {
        root,
        components: collection.components,
        tagKey: options.tagKey ?? 'type',
        leafPlugins,
        requiredLeafPlugins,
    };
}

export function createCrdtDocument<T>(
    initial: T,
    collection: IJsonSchemaCollection<'3.1', [T]>,
    options: CreateCrdtDocumentOptions,
): CrdtDocument<T> {
    const schema = createCrdtSchemaContext(collection, options);
    const leafValues: LeafValues = new Map();
    const meta = buildMeta(initial as JsonValue, schema.root, schema, options.timestamp, leafValues);
    return {
        state: materialize(meta, initial, schema, meta, leafValues) as T,
        meta,
        pending: [],
        schema,
    };
}
