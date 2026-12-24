export {applyCrdtUpdate} from './apply.js';
export {compareTimestamps, newer} from './clock.js';
export {createCrdtDocument, createCrdtSchemaContext} from './document.js';
export {fractionalIndexBetween} from './fractionalIndex.js';
export {
    applyLocalCommand,
    applyRemoteHistoryUpdate,
    applyRemoteUpdate,
    canRedoLocalCommand,
    canUndoLocalCommand,
    createCrdtLocalHistory,
    latestCrdtUpdateBatchTimestamp,
    latestCrdtUpdateTimestamp,
    redoLocalCommand,
    receiveRemoteUpdate,
    undoLocalCommand,
} from './history.js';
export * as hlc from './hlc.js';
export {materialize} from './materialize.js';
export {versionOf} from './metadata.js';
export {CrdtDocumentMergeError, mergeCrdtDocuments} from './merge.js';
export {
    assertRequiredLeafPlugins,
    builderExtensionsFromLeafPlugins,
    createLeafPluginRegistry,
    leafPluginDescriptor,
    sortLeafPluginDescriptors,
} from './plugins.js';
export {
    changedNormalPathsForCrdtUpdate,
    crdtPathForExisting,
    getMetaAtPath,
    normalPathForCrdtPath,
} from './path.js';
export {collectRequiredLeafPlugins} from './schema.js';
export {createCrdtUpdates} from './updates.js';
export {
    actorForTimestamp,
    advanceTimestamp,
    documentVersionVector,
    mergeVectors,
    vectorDominates,
    type VersionVector,
} from './vector.js';
export {
    CrdtUpdateValidationError,
    createCrdtUpdateValidator,
    validateCrdtUpdate,
} from './validation.js';
export type {
    ApplyLocalCommandResult,
    BlockedEffect,
    CrdtLocalHistory,
    LocalEffect,
    UndoRedoResult,
} from './history.js';
export type {
    CrdtUpdateValidationIssue,
    CrdtUpdateValidationResult,
    CrdtUpdateValidator,
    CrdtUpdateValidatorOptions,
} from './validation.js';
export type {
    LeafCrdtPlugin,
    LeafCrdtPluginAny,
    LeafMergeInput,
    LeafMergeResult,
    LeafOperationValidationIssue,
    LeafOperationValidationResult,
    LeafPluginDescriptor,
    LeafPluginRegistry,
} from './plugins.js';
export type * from './types.js';
