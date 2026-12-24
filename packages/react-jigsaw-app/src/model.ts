import {createHistoryContext} from '@umkehr/react';
import {createSyncedContext} from '@umkehr/react-crdt';
import {
    JIGSAW_DOC_ID,
    initialJigsawState,
    initialJigsawTimestamp,
    jigsawSchema,
    validateJigsawState,
    type Coord,
    type JigsawSubBoard,
    type JigsawState,
} from './schema.js';
import {
    defaultMonotileJigsawBoardOptions,
    defaultTessellatedJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    generateJigsawBoard,
    initialJigsawArtifacts,
    currentJigsawImage,
    isJigsawImageArtifact,
    isJigsawMobiusOrientation,
    isJigsawSurface,
    jigsawImageTargetMaxEdgeForBoard,
    jigsawContentImageSizeForArtifact,
    jigsawMobiusOrientationForImageArtifact,
    jigsawArtifactStore,
    normalizedJigsawImageTargetMaxEdge,
    processedJigsawImageSize,
    type JigsawBoardOptions,
    type JigsawBoardArtifact,
    type JigsawImageArtifact,
    type JigsawImageMimeType,
    type JigsawImageRef,
    type JigsawMobiusOrientation,
    type JigsawPiece,
    type JigsawSurface,
    type JigsawTessellatedBoardOptions,
    type JigsawTessellatedShape,
    type JigsawTessellationPaths,
    type JigsawTessellationPreset,
    type JigsawVoronoiFundamentalShape,
    type PathSegment,
} from './artifacts.js';

export {
    JIGSAW_DOC_ID,
    initialJigsawState,
    initialJigsawTimestamp,
    jigsawSchema,
    validateJigsawState,
    defaultMonotileJigsawBoardOptions,
    defaultTessellatedJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    generateJigsawBoard,
    initialJigsawArtifacts,
    currentJigsawImage,
    isJigsawImageArtifact,
    isJigsawMobiusOrientation,
    isJigsawSurface,
    jigsawImageTargetMaxEdgeForBoard,
    jigsawContentImageSizeForArtifact,
    jigsawMobiusOrientationForImageArtifact,
    jigsawArtifactStore,
    normalizedJigsawImageTargetMaxEdge,
    processedJigsawImageSize,
    type Coord,
    type JigsawSubBoard,
    type JigsawBoardOptions,
    type JigsawBoardArtifact,
    type JigsawImageArtifact,
    type JigsawImageMimeType,
    type JigsawImageRef,
    type JigsawMobiusOrientation,
    type JigsawSurface,
    type JigsawTessellatedBoardOptions,
    type JigsawTessellatedShape,
    type JigsawTessellationPaths,
    type JigsawTessellationPreset,
    type JigsawVoronoiFundamentalShape,
    type JigsawPiece,
    type JigsawState,
    type PathSegment,
};

export type JigsawEphemeralData = {
    type: 'jigsaw-strangers:social';
    message: unknown;
};

export const [ProvideJigsawHistory, useJigsawHistory] = createHistoryContext<
    JigsawState,
    never,
    'type'
>('type');

export const [ProvideJigsaw, useJigsaw] = createSyncedContext<
    JigsawState,
    'type',
    JigsawEphemeralData
>('type', undefined, {
    validateEphemeralData: isJigsawEphemeralData,
    maxEphemeralBytes: 2048,
});

function isJigsawEphemeralData(input: unknown): input is JigsawEphemeralData {
    return (
        typeof input === 'object' &&
        input !== null &&
        !Array.isArray(input) &&
        (input as {type?: unknown}).type === 'jigsaw-strangers:social'
    );
}
