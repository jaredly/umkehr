import type {IJsonSchemaCollection, IValidation} from 'typia';
import {blankHistory, type History, type LeafBuilderExtensionAny} from '@umkehr/core';
import {
    createCrdtDocument,
    createCrdtLocalHistory,
    createCrdtSchemaContext,
    hlc,
    leafPluginDescriptor,
    type CrdtDocument,
    type CrdtLocalHistory,
    type HlcTimestamp,
    type LeafCrdtPluginAny,
} from '@umkehr/crdt';
import {
    initialArtifactsForStore,
    type ArtifactStore,
    type SerializedArtifact,
} from './artifacts.js';

export type DocumentInitParams = Record<string, unknown>;

export type CrdtDocumentInitializer<
    TState,
    TInit extends DocumentInitParams = DocumentInitParams,
> = {
    required?: boolean;
    defaultParams(): TInit;
    validate(value: TInit): {success: true; data: TInit} | {success: false; message: string};
    prepare?(params: TInit): Promise<TInit> | TInit;
    initialState(params: TInit): TState;
    initialArtifacts?(params: TInit): SerializedArtifact[];
};

export type CrdtAppDefinition<
    TState,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
> = {
    id: string;
    title: string;
    schemaVersion: number;
    tagKey: string;
    schema: IJsonSchemaCollection<'3.1', [TState]>;
    leafPlugins?: readonly LeafCrdtPluginAny[];
    builderExtensions?: Extensions;
    validateState(input: unknown): IValidation<TState>;
    initialState: TState;
    initialTimestamp?: HlcTimestamp;
    artifacts?: ArtifactStore;
    documentInit?: CrdtDocumentInitializer<TState, any>;
};

/** What it takes to check and hydrate a document that arrived without its leaf plugins. */
export type CrdtDocumentConfig<TState> = Pick<
    CrdtAppDefinition<TState>,
    'schema' | 'tagKey' | 'leafPlugins' | 'validateState'
>;

export function createInitialCrdtHistory<TState>(
    app: CrdtAppDefinition<TState, readonly LeafBuilderExtensionAny[]>,
    initParams?: unknown,
): CrdtLocalHistory<TState> {
    return createCrdtLocalHistory(
        createCrdtDocument(initialStateForApp(app, initParams), app.schema, {
            timestamp: app.initialTimestamp ?? defaultInitialTimestamp,
            tagKey: app.tagKey,
            leafPlugins: app.leafPlugins,
        }),
    );
}

export function cloneSerializableCrdtLocalHistory<TState>(
    history: CrdtLocalHistory<TState>,
): CrdtLocalHistory<TState> {
    return {
        base: cloneSerializableCrdtDocument(history.base),
        doc: cloneSerializableCrdtDocument(history.doc),
        updates: structuredClone(history.updates),
    };
}

export function hydrateCrdtLocalHistoryForApp<TState>(
    history: CrdtLocalHistory<TState>,
    app: CrdtAppDefinition<TState, readonly LeafBuilderExtensionAny[]>,
): CrdtLocalHistory<TState> {
    const schema = createCrdtSchemaContext(app.schema, app);
    return {
        base: {...history.base, schema},
        doc: {...history.doc, schema},
        updates: history.updates,
    };
}

export function createInitialHistory<TState, TAnnotations = never>(
    app: CrdtAppDefinition<TState, readonly LeafBuilderExtensionAny[]>,
    initParams?: unknown,
): History<TState, TAnnotations> {
    return blankHistory<TState, TAnnotations>(initialStateForApp(app, initParams));
}

export function initialArtifactsForApp<TState>(
    app: CrdtAppDefinition<TState, readonly LeafBuilderExtensionAny[]>,
    initParams?: unknown,
): SerializedArtifact[] {
    if (!app.documentInit?.initialArtifacts) return initialArtifactsForStore(app.artifacts);
    const params = validatedDocumentInitParams(app.documentInit, initParams);
    return app.documentInit.initialArtifacts(params);
}

export async function prepareDocumentInitParamsForApp<TState>(
    app: CrdtAppDefinition<TState, readonly LeafBuilderExtensionAny[]>,
    initParams?: unknown,
): Promise<unknown> {
    if (!app.documentInit) return initParams;
    const params = validatedDocumentInitParams(app.documentInit, initParams);
    const prepared = app.documentInit.prepare ? await app.documentInit.prepare(params) : params;
    return validatedDocumentInitParams(app.documentInit, prepared);
}

const defaultInitialTimestamp = hlc.pack(hlc.init('seed', 0));

export function cloneSerializableCrdtDocument<TState>(doc: CrdtDocument<TState>): CrdtDocument<TState> {
    return {
        state: structuredClone(doc.state),
        meta: structuredClone(doc.meta),
        pending: structuredClone(doc.pending),
        schema: {
            root: structuredClone(doc.schema.root),
            components: structuredClone(doc.schema.components),
            tagKey: doc.schema.tagKey,
            leafPlugins: {},
            requiredLeafPlugins: structuredClone(
                doc.schema.requiredLeafPlugins.length
                    ? doc.schema.requiredLeafPlugins
                    : Object.values(doc.schema.leafPlugins).map(leafPluginDescriptor),
            ),
        },
    };
}

export function hydrateCrdtDocumentForApp<TState>(
    document: CrdtDocument<TState>,
    app: Pick<CrdtDocumentConfig<TState>, 'schema' | 'tagKey' | 'leafPlugins'>,
): CrdtDocument<TState> {
    return {...document, schema: createCrdtSchemaContext(app.schema, app)};
}

function initialStateForApp<TState>(
    app: CrdtAppDefinition<TState, readonly LeafBuilderExtensionAny[]>,
    initParams?: unknown,
): TState {
    if (!app.documentInit) return app.initialState;
    const params = validatedDocumentInitParams(app.documentInit, initParams);
    return app.documentInit.initialState(params);
}

function validatedDocumentInitParams<TInit extends DocumentInitParams>(
    initializer: CrdtDocumentInitializer<unknown, TInit>,
    initParams: unknown,
): TInit {
    const candidate = initParams === undefined ? initializer.defaultParams() : initParams;
    const result = initializer.validate(candidate as TInit);
    if (!result.success) throw new Error(result.message);
    return result.data;
}
