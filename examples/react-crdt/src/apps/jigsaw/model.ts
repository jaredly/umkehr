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
    initialJigsawArtifacts,
    currentJigsawImage,
    isJigsawPieceCount,
    isJigsawImageArtifact,
    isJigsawSurface,
    jigsawArtifactStore,
    processedJigsawImageSize,
    stockJigsawImageSize,
    type JigsawBoardArtifact,
    type JigsawGenerationType,
    type JigsawImageArtifact,
    type JigsawImageMimeType,
    type JigsawImageRef,
    type JigsawPiece,
    type JigsawPieceCount,
    type JigsawSurface,
    type PathSegment,
} from './artifacts';

export {
    JIGSAW_DOC_ID,
    initialJigsawState,
    initialJigsawTimestamp,
    jigsawSchema,
    validateJigsawState,
    initialJigsawArtifacts,
    currentJigsawImage,
    isJigsawPieceCount,
    isJigsawImageArtifact,
    isJigsawSurface,
    jigsawArtifactStore,
    processedJigsawImageSize,
    stockJigsawImageSize,
    type Coord,
    type JigsawBoardArtifact,
    type JigsawGenerationType,
    type JigsawImageArtifact,
    type JigsawImageMimeType,
    type JigsawImageRef,
    type JigsawPieceCount,
    type JigsawSurface,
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
