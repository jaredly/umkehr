import {createHistoryContext} from 'umkehr/react';
import {createSyncedContext} from 'umkehr/react-crdt';
import {
    JIGSAW_DOC_ID,
    initialJigsawState,
    initialJigsawTimestamp,
    jigsawSchema,
    validateJigsawState,
    type Coord,
    type JigsawState,
} from './schema';
import {
    DEFAULT_JIGSAW_PIECE_COUNT,
    defaultMonotileJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    generateJigsawBoard,
    initialJigsawArtifacts,
    currentJigsawImage,
    isJigsawPieceCount,
    isJigsawImageArtifact,
    isJigsawMobiusOrientation,
    isJigsawSurface,
    jigsawArtifactStore,
    processedJigsawImageSize,
    stockJigsawImageSize,
    type JigsawBoardOptions,
    type JigsawBoardArtifact,
    type JigsawGenerationType,
    type JigsawImageArtifact,
    type JigsawImageMimeType,
    type JigsawImageRef,
    type JigsawMobiusOrientation,
    type JigsawPiece,
    type JigsawPieceCount,
    type JigsawSurface,
    type JigsawVoronoiFundamentalShape,
    type PathSegment,
} from './artifacts';

export {
    JIGSAW_DOC_ID,
    initialJigsawState,
    initialJigsawTimestamp,
    jigsawSchema,
    validateJigsawState,
    DEFAULT_JIGSAW_PIECE_COUNT,
    defaultMonotileJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    generateJigsawBoard,
    initialJigsawArtifacts,
    currentJigsawImage,
    isJigsawPieceCount,
    isJigsawImageArtifact,
    isJigsawMobiusOrientation,
    isJigsawSurface,
    jigsawArtifactStore,
    processedJigsawImageSize,
    stockJigsawImageSize,
    type Coord,
    type JigsawBoardOptions,
    type JigsawBoardArtifact,
    type JigsawGenerationType,
    type JigsawImageArtifact,
    type JigsawImageMimeType,
    type JigsawImageRef,
    type JigsawMobiusOrientation,
    type JigsawPieceCount,
    type JigsawSurface,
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
>(
    'type',
    undefined,
    {
        validateEphemeralData: isJigsawEphemeralData,
        maxEphemeralBytes: 2048,
    },
);

function isJigsawEphemeralData(input: unknown): input is JigsawEphemeralData {
    return (
        typeof input === 'object' &&
        input !== null &&
        !Array.isArray(input) &&
        (input as {type?: unknown}).type === 'jigsaw-strangers:social'
    );
}
