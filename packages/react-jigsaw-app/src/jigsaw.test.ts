import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {artifactFingerprintHash} from '@umkehr/crdt-app';
import {
    JIGSAW_ARTIFACT_IMAGE_REF,
    JIGSAW_BOARD_ARTIFACT_ID,
    JIGSAW_BOARD_KIND,
    JIGSAW_BOARD_VERSION,
    JIGSAW_IMAGE_ARTIFACT_ID,
    JIGSAW_IMAGE_KIND,
    JIGSAW_IMAGE_VERSION,
    currentJigsawBoard,
    currentJigsawImage,
    defaultTessellatedJigsawBoardOptions,
    generateJigsawBoard,
    initialJigsawArtifacts,
    isJigsawImageArtifact,
    isJigsawSurface,
    jigsawArtifactStore,
    jigsawImageTargetMaxEdgeForBoard,
    processedJigsawImageSize,
    type Coord,
    type JigsawBoardOptions,
    type JigsawBoardArtifact,
    type JigsawImageArtifact,
    type JigsawMobiusOrientation,
    type JigsawSurface,
} from './artifacts.js';
import {jigsawApp} from './JigsawApp.js';
import {
    boardOptionsForCatalogImage,
    boardOptionsForStockImage,
    catalogImageVariantForBoardOptions,
} from './catalogImageProcessing.js';
import {puzzleCatalogImages} from './catalogImages.js';
import {initialJigsawState, validateJigsawState, type JigsawState} from './schema.js';
import {
    anchorPieceForComponent,
    arrangeUnplacedPieces,
    arrangeUnplacedPiecesBestFirstGrid,
    arrangeUnplacedPiecesPerimeterShelves,
    buildPuzzleLayout,
    canonicalMobiusPoint,
    canonicalTorusPoint,
    canonicalMobiusConnectionKey,
    connectionKey,
    connectionPatch,
    dropAuthorityPiece,
    draggedMobiusPairsOutsideSurface,
    effectiveConnections,
    endpointPolygonForPiece,
    estimatedPieceSize,
    findNonOverlappingComponentPlacement,
    horizontallyLockedMobiusLoopPositions,
    isInsideTorusViewport,
    isJigsawPuzzleComplete,
    jigsawCluePatch,
    jigsawCompletionStats,
    jigsawDragRenderSpace,
    isOuterPosition,
    isPlacedPieceOutsideStage,
    localUnplacedDisplayPieces,
    mobiusDistance,
    mobiusPairPosition,
    mobiusPieceCopiesForRender,
    outerPosition,
    pairedPiece,
    nearestEquivalentPoint,
    packingMetricsForPositions,
    packingPolygonArea,
    pieceBorderDistanceFromStage,
    placementSpaceForPosition,
    placedPieceOverlapRatio,
    overlapArea,
    polygonOverlapArea,
    polygonOverlapRatio,
    positiveModulo,
    positionPatch,
    positionPoint,
    positionsForComponent,
    positionsForSnap,
    pieceDepths,
    projectJigsawDrag,
    projectJigsawBoard,
    projectedPositions,
    rectForPiece,
    rectsOverlap,
    shouldRenderLayoutPiece,
    snapCandidates,
    snapDistanceForBoard,
    snapStrength,
    snapThreshold,
    sortedSubBoardEntries,
    surfacePosition,
    surfaceSizeForBoard,
    shufflePreviewMarginForStage,
    subBoardPosition,
    subBoardsForState,
    torusLogicalDropPosition,
    torusPieceCopies,
    unplacedPieceIsAvailable,
    unplacedPieces,
    validConnections,
    wrappedDistance,
} from './jigsaw.js';

type JigsawStateSnapshot = {
    board: JigsawBoardArtifact;
    state: JigsawState;
    positionVersions?: Record<string, string>;
};

type TestVoronoiOverrides = Partial<
    Omit<Extract<JigsawBoardOptions, {type: 'voronoi'}>, 'type' | 'surface' | 'mobiusOrientation'>
> & {
    type?: 'voronoi';
    surface?: JigsawSurface;
    mobiusOrientation?: JigsawMobiusOrientation;
};

function testSquareVoronoiOptions(
    pieceCount = 12,
    overrides: TestVoronoiOverrides = {},
): JigsawBoardOptions {
    const grid = gridForTestPieceCount(pieceCount);
    const edgeLength = 720 / grid.cols;
    const imageSize = overrides.imageSize ?? {width: 720, height: edgeLength * grid.rows};
    const shapesAcross = overrides.shapesAcross ?? grid.cols;
    const surface = overrides.surface ?? 'plane';
    const common = {
        type: 'voronoi' as const,
        fundamentalShape: 'square' as const,
        imageSize,
        shapesAcross,
        shapesDown: shapesAcross * (imageSize.height / imageSize.width),
        jitterRatio: 0,
        dropAreaRatio: 0,
        tabs: false,
        suppressTabsBelowEdgeLengthRatio: 0.2,
        seed: 'jigsaw',
        margin: {width: 0, color: '#000000'},
        ...overrides,
        tabOffset: overrides.tabOffset ?? 0,
    };
    if (surface === 'mobius') {
        return {
            ...common,
            surface,
            mobiusOrientation: overrides.mobiusOrientation ?? 'vertical',
        };
    }
    return {
        ...common,
        surface,
        mobiusOrientation: null,
    };
}

function testSquareVoronoiBoard(pieceCount = 12, overrides: TestVoronoiOverrides = {}) {
    return generateJigsawBoard(testSquareVoronoiOptions(pieceCount, overrides));
}

function spanningTreeConnectionsForBoard(
    board: JigsawBoardArtifact,
    keyForEdge: (from: number, to: number) => string = connectionKey,
): JigsawState['connections'] {
    const connections: JigsawState['connections'] = {};
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length) {
        const from = queue.shift()!;
        for (const neighbor of board.pieces[from]?.neighbors ?? []) {
            if (seen.has(neighbor.piece)) continue;
            seen.add(neighbor.piece);
            queue.push(neighbor.piece);
            connections[keyForEdge(from, neighbor.piece)] = 1;
        }
    }
    return connections;
}

function testInitialJigsawArtifacts(
    pieceCount = 12,
    input: TestVoronoiOverrides & {imageArtifact?: JigsawImageArtifact} = {},
) {
    return initialJigsawArtifacts({
        ...testSquareVoronoiOptions(pieceCount, input),
        ...(input.imageArtifact ? {imageArtifact: input.imageArtifact} : {}),
    });
}

function gridForTestPieceCount(pieceCount: number) {
    switch (pieceCount) {
        case 9:
            return {cols: 3, rows: 3};
        case 12:
            return {cols: 4, rows: 3};
        case 30:
            return {cols: 6, rows: 5};
        case 60:
            return {cols: 10, rows: 6};
        case 120:
            return {cols: 15, rows: 8};
        case 600:
            return {cols: 30, rows: 20};
        case 1000:
            return {cols: 40, rows: 25};
        default: {
            const cols = Math.max(1, Math.ceil(Math.sqrt((pieceCount * 4) / 3)));
            return {cols, rows: Math.max(1, Math.ceil(pieceCount / cols))};
        }
    }
}

describe('jigsaw board artifacts', () => {
    it.each([
        [12, 4, 3],
        [30, 6, 5],
        [60, 10, 6],
        [120, 15, 8],
        [600, 30, 20],
        [1000, 40, 25],
    ] satisfies Array<[number, number, number]>)(
        'generates a %s-piece %sx%s square Voronoi board',
        (pieceCount, cols, rows) => {
            const board = testSquareVoronoiBoard(pieceCount);
            expect(board.id).toBe(JIGSAW_BOARD_ARTIFACT_ID);
            expect(board.image).toBe('stock:hue');
            expect(board.pieces).toHaveLength(pieceCount);
            expect(estimatedPieceSize(board)).toEqual({
                width: board.imageSize.width / cols,
                height: board.imageSize.height / rows,
            });
            board.pieces.forEach((piece) => {
                expect(piece.bounds).toEqual({
                    left: -board.imageSize.width / cols / 2,
                    top: -board.imageSize.height / rows / 2,
                    width: board.imageSize.width / cols,
                    height: board.imageSize.height / rows,
                });
            });
        },
    );

    it('defaults plane boards by omitting the surface field', () => {
        const board = testSquareVoronoiBoard(12);
        expect(isJigsawSurface('plane')).toBe(true);
        expect(isJigsawSurface('torus')).toBe(true);
        expect(isJigsawSurface('sphere')).toBe(false);
        expect(board.surface).toBeUndefined();
        expect(testInitialJigsawArtifacts(12, {surface: 'plane'})[0].data).not.toHaveProperty(
            'surface',
        );
    });

    it('generates square Voronoi torus boards with wrapped neighbors and shortest offsets', () => {
        const board = testSquareVoronoiBoard(12, {surface: 'torus'});
        expect(board.surface).toBe('torus');
        expect(board.title).toBe('12 piece torus hue puzzle');
        expect(board.pieces.every((piece) => piece.neighbors.length === 4)).toBe(true);

        const rightToLeft = board.pieces[3].neighbors.find((neighbor) => neighbor.piece === 0);
        const leftToRight = board.pieces[0].neighbors.find((neighbor) => neighbor.piece === 3);
        expect(rightToLeft?.offset).toEqual({x: 180, y: 0});
        expect(leftToRight?.offset).toEqual({x: -180, y: -0});

        const bottomToTop = board.pieces[8].neighbors.find((neighbor) => neighbor.piece === 0);
        const topToBottom = board.pieces[0].neighbors.find((neighbor) => neighbor.piece === 8);
        expect(bottomToTop?.offset).toEqual({x: 0, y: 180});
        expect(topToBottom?.offset).toEqual({x: -0, y: -180});

        expect(
            validConnections(board, {[connectionKey(3, 0)]: 1, [connectionKey(8, 0)]: 1}),
        ).toEqual([
            {key: connectionKey(3, 0), from: 3, to: 0, strength: 1},
            {key: connectionKey(8, 0), from: 8, to: 0, strength: 1},
        ]);
    });

    it('generates tabbed square Voronoi torus seam geometry', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'torus',
            tabs: true,
            seed: 'torus-tabs',
        });
        expect(board.surface).toBe('torus');
        expect(board.pieces.every((piece) => piece.neighbors.length === 4)).toBe(true);
        expect(board.pieces.some((piece) => hasCurvedSegment(piece.mask))).toBe(true);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            piece.neighbors.forEach((neighbor) => {
                const reverse = board.pieces[neighbor.piece].neighbors.find(
                    (entry) => entry.piece === index,
                );
                expect(reverse).toBeTruthy();
                expect(reverse?.offset.x).toBeCloseTo(-neighbor.offset.x);
                expect(reverse?.offset.y).toBeCloseTo(-neighbor.offset.y);
            });
        });
    });

    it('generates concrete Voronoi board geometry', () => {
        const board = testSquareVoronoiBoard(30, {
            type: 'voronoi',
            jitterRatio: 0.18,
            seed: 'voronoi',
        });
        expect(board.id).toBe(JIGSAW_BOARD_ARTIFACT_ID);
        expect(board.image).toBe('stock:hue');
        expect(board.pieces).toHaveLength(30);
        expect(board.title).toContain('Voronoi');
        expect(totalMaskArea(board)).toBeCloseTo(
            board.imageSize.width * board.imageSize.height,
            -4,
        );

        board.pieces.forEach((piece, index) => {
            expect(Number.isFinite(piece.center.x)).toBe(true);
            expect(Number.isFinite(piece.center.y)).toBe(true);
            expect(piece.bounds.width).toBeGreaterThan(0);
            expect(piece.bounds.height).toBeGreaterThan(0);
            expect(piece.mask.length).toBeGreaterThanOrEqual(3);
            expect(maskFitsBounds(piece)).toBe(true);
            piece.neighbors.forEach((neighbor) => {
                const reverse = board.pieces[neighbor.piece].neighbors.find(
                    (entry) => entry.piece === index,
                );
                expect(reverse).toBeTruthy();
                expect(reverse?.offset.x).toBeCloseTo(-neighbor.offset.x);
                expect(reverse?.offset.y).toBeCloseTo(-neighbor.offset.y);
            });
        });
    });

    it('generates square Voronoi board geometry for an uploaded image size', () => {
        const board = testSquareVoronoiBoard(30, {
            image: JIGSAW_ARTIFACT_IMAGE_REF,
            imageSize: {width: 640, height: 360},
            imageName: 'lake.jpg',
        });
        expect(board.image).toBe(JIGSAW_ARTIFACT_IMAGE_REF);
        expect(board.imageSize).toEqual({width: 640, height: 360});
        expect(board.title).toBe('24 piece lake.jpg puzzle');
        expect(estimatedPieceSize(board).width).toBeCloseTo(640 / 6);
        expect(estimatedPieceSize(board).height).toBeCloseTo(640 / 6);
        expect(board.pieces[0].bounds).toEqual({
            left: -640 / 6 / 2,
            top: -640 / 6 / 2,
            width: 640 / 6,
            height: 640 / 6,
        });
    });

    it('generates Voronoi board geometry for an uploaded image size', () => {
        const board = testSquareVoronoiBoard(30, {
            type: 'voronoi',
            jitterRatio: 0.18,
            image: JIGSAW_ARTIFACT_IMAGE_REF,
            imageSize: {width: 360, height: 640},
            imageName: 'portrait.webp',
        });
        expect(board.image).toBe(JIGSAW_ARTIFACT_IMAGE_REF);
        expect(board.imageSize).toEqual({width: 360, height: 640});
        expect(board.title).toBe('66 piece Voronoi portrait.webp puzzle');
        expect(board.pieces).toHaveLength(66);
        expect(totalMaskArea(board)).toBeCloseTo(360 * 640, -4);
    });

    it('generates tabbed square Voronoi board geometry', () => {
        const board = testSquareVoronoiBoard(30, {tabs: true});
        expect(board.pieces).toHaveLength(30);
        expect(board.title).toBe('30 piece tabbed hue puzzle');
        expect(board.pieces.some((piece) => hasCurvedSegment(piece.mask))).toBe(true);
        expect(maxCurveExcursion(board)).toBeGreaterThan(20);

        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            piece.neighbors.forEach((neighbor) => {
                const reverse = board.pieces[neighbor.piece].neighbors.find(
                    (entry) => entry.piece === index,
                );
                expect(reverse).toBeTruthy();
                expect(reverse?.offset.x).toBeCloseTo(-neighbor.offset.x);
                expect(reverse?.offset.y).toBeCloseTo(-neighbor.offset.y);
            });
        });
    });

    it('generates tabbed Voronoi board geometry', () => {
        const board = testSquareVoronoiBoard(30, {type: 'voronoi', jitterRatio: 0.18, tabs: true});
        expect(board.pieces).toHaveLength(30);
        expect(board.title).toContain('tabbed Voronoi');
        expect(board.pieces.some((piece) => hasCurvedSegment(piece.mask))).toBe(true);
        expect(maxCurveExcursion(board)).toBeGreaterThan(12);

        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            piece.neighbors.forEach((neighbor) => {
                const reverse = board.pieces[neighbor.piece].neighbors.find(
                    (entry) => entry.piece === index,
                );
                expect(reverse).toBeTruthy();
                expect(reverse?.offset.x).toBeCloseTo(-neighbor.offset.x);
                expect(reverse?.offset.y).toBeCloseTo(-neighbor.offset.y);
            });
        });
    });

    it('generates periodic Voronoi torus board geometry', () => {
        const board = testSquareVoronoiBoard(30, {
            type: 'voronoi',
            jitterRatio: 0.18,
            surface: 'torus',
            seed: 'periodic-voronoi',
        });
        expect(board.surface).toBe('torus');
        expect(board.pieces).toHaveLength(30);
        expect(board.title).toContain('torus Voronoi');

        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expect(piece.neighbors.length).toBeGreaterThanOrEqual(3);
            piece.neighbors.forEach((neighbor) => {
                expect(neighbor.piece).not.toBe(index);
                const reverse = board.pieces[neighbor.piece].neighbors.find(
                    (entry) => entry.piece === index,
                );
                expect(reverse).toBeTruthy();
                expect(reverse?.offset.x).toBeCloseTo(-neighbor.offset.x);
                expect(reverse?.offset.y).toBeCloseTo(-neighbor.offset.y);
            });
        });

        const seamNeighbor = board.pieces.findIndex((piece, index) =>
            piece.neighbors.some((neighbor) => {
                const other = board.pieces[neighbor.piece];
                const rawDx = Math.abs(other.center.x - board.pieces[index].center.x);
                const rawDy = Math.abs(other.center.y - board.pieces[index].center.y);
                return rawDx > board.imageSize.width / 2 || rawDy > board.imageSize.height / 2;
            }),
        );
        expect(seamNeighbor).toBeGreaterThanOrEqual(0);
    });

    it('generates tabbed periodic Voronoi torus board geometry', () => {
        const board = testSquareVoronoiBoard(30, {
            type: 'voronoi',
            surface: 'torus',
            tabs: true,
            seed: 'periodic-voronoi-tabs',
        });
        expect(board.surface).toBe('torus');
        expect(board.pieces).toHaveLength(30);
        expect(board.pieces.some((piece) => hasCurvedSegment(piece.mask))).toBe(true);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            piece.neighbors.forEach((neighbor) => {
                const reverse = board.pieces[neighbor.piece].neighbors.find(
                    (entry) => entry.piece === index,
                );
                expect(reverse).toBeTruthy();
                expect(reverse?.offset.x).toBeCloseTo(-neighbor.offset.x);
                expect(reverse?.offset.y).toBeCloseTo(-neighbor.offset.y);
            });
        });
    });

    it('uses a seed for reproducible tabbed square Voronoi randomness', () => {
        const a = testSquareVoronoiBoard(30, {tabs: true, seed: 'tabs-a'});
        const b = testSquareVoronoiBoard(30, {tabs: true, seed: 'tabs-a'});
        const c = testSquareVoronoiBoard(30, {tabs: true, seed: 'tabs-b'});

        expect(a).toEqual(b);
        expect(a.pieces.map((piece) => piece.mask)).not.toEqual(
            c.pieces.map((piece) => piece.mask),
        );
    });

    it('uses a seed for reproducible Voronoi site and tab randomness', () => {
        const a = testSquareVoronoiBoard(30, {
            type: 'voronoi',
            jitterRatio: 0.18,
            tabs: true,
            seed: 1234,
        });
        const b = testSquareVoronoiBoard(30, {
            type: 'voronoi',
            jitterRatio: 0.18,
            tabs: true,
            seed: 1234,
        });
        const c = testSquareVoronoiBoard(30, {
            type: 'voronoi',
            jitterRatio: 0.18,
            tabs: true,
            seed: 5678,
        });

        expect(a).toEqual(b);
        expect(a.pieces.map((piece) => piece.center)).not.toEqual(
            c.pieces.map((piece) => piece.center),
        );
    });

    it('uses Voronoi neighbor geometry for connection validation', () => {
        const board = testSquareVoronoiBoard(30, {type: 'voronoi'});
        const neighbor = board.pieces[0].neighbors[0];
        expect(validConnections(board, {[connectionKey(0, neighbor.piece)]: 1})).toEqual([
            {key: connectionKey(0, neighbor.piece), from: 0, to: neighbor.piece, strength: 1},
        ]);

        const nonNeighbor = board.pieces.findIndex(
            (_piece, index) =>
                index !== 0 && !board.pieces[0].neighbors.some((entry) => entry.piece === index),
        );
        expect(nonNeighbor).toBeGreaterThan(0);
        expect(validConnections(board, {[connectionKey(0, nonNeighbor)]: 1})).toEqual([]);
    });

    it.each([
        [600, [0, 17, 29, 300, 570, 599]],
        [1000, [0, 23, 39, 500, 960, 999]],
    ] satisfies Array<[number, number[]]>)(
        'generates viable %s-piece Voronoi board geometry',
        (pieceCount, sampleIndexes) => {
            const board = testSquareVoronoiBoard(pieceCount, {
                type: 'voronoi',
                jitterRatio: 0.18,
                seed: `viable-${pieceCount}`,
            });
            expect(board.id).toBe(JIGSAW_BOARD_ARTIFACT_ID);
            expect(board.image).toBe('stock:hue');
            expect(board.pieces).toHaveLength(pieceCount);
            expect(board.title).toContain('Voronoi');
            expect(totalMaskArea(board)).toBeCloseTo(
                board.imageSize.width * board.imageSize.height,
                -4,
            );

            sampleIndexes.forEach((index) => {
                const piece = board.pieces[index];
                expect(Number.isFinite(piece.center.x)).toBe(true);
                expect(Number.isFinite(piece.center.y)).toBe(true);
                expect(piece.bounds.width).toBeGreaterThan(0);
                expect(piece.bounds.height).toBeGreaterThan(0);
                expect(piece.mask.length).toBeGreaterThanOrEqual(3);
                expect(piece.neighbors.length).toBeGreaterThanOrEqual(2);
                expect(maskFitsBounds(piece)).toBe(true);
                piece.neighbors.forEach((neighbor) => {
                    const reverse = board.pieces[neighbor.piece].neighbors.find(
                        (entry) => entry.piece === index,
                    );
                    expect(reverse).toBeTruthy();
                    expect(reverse?.offset.x).toBeCloseTo(-neighbor.offset.x);
                    expect(reverse?.offset.y).toBeCloseTo(-neighbor.offset.y);
                });
            });

            expect(
                board.pieces.reduce((sum, piece) => sum + piece.neighbors.length, 0),
            ).toBeGreaterThan(pieceCount);
            const source = board.pieces.findIndex((piece) => piece.neighbors.length > 0);
            expect(source).toBeGreaterThanOrEqual(0);
            const sourceNeighbor = board.pieces[source].neighbors[0];
            expect(
                validConnections(board, {[connectionKey(source, sourceNeighbor.piece)]: 1}),
            ).toEqual([
                {
                    key: connectionKey(source, sourceNeighbor.piece),
                    from: source,
                    to: sourceNeighbor.piece,
                    strength: 1,
                },
            ]);
        },
    );

    it.each([12, 600, 1000])(
        'generates reciprocal neighbor offsets for %s pieces',
        (pieceCount) => {
            const board = testSquareVoronoiBoard(pieceCount);
            board.pieces.forEach((piece, index) => {
                piece.neighbors.forEach((neighbor) => {
                    const reverse = board.pieces[neighbor.piece].neighbors.find(
                        (entry) => entry.piece === index,
                    );
                    expect(reverse).toBeTruthy();
                    expect(reverse?.offset.x).toBeCloseTo(-neighbor.offset.x);
                    expect(reverse?.offset.y).toBeCloseTo(-neighbor.offset.y);
                });
            });
        },
    );

    it('serializes, manifests, and loads the current board', () => {
        const manifest = jigsawArtifactStore.manifest();
        expect(manifest).toEqual([
            expect.objectContaining({
                id: JIGSAW_BOARD_ARTIFACT_ID,
                kind: 'jigsaw-board',
                version: JIGSAW_BOARD_VERSION,
            }),
        ]);
        const serialized = jigsawArtifactStore.serialize(JIGSAW_BOARD_ARTIFACT_ID);
        expect(serialized?.data).toEqual(currentJigsawBoard());
        expect(jigsawArtifactStore.createInitial?.()[0].data).toMatchObject({
            pieceCount: 100,
        });
        if (serialized) jigsawArtifactStore.load(serialized);
        expect(currentJigsawBoard()).toEqual(serialized?.data);
    });

    it('serializes, manifests, and loads uploaded image artifacts', () => {
        const image = testImageArtifact();
        const artifacts = testInitialJigsawArtifacts(60, {type: 'voronoi', imageArtifact: image});
        expect(artifacts).toHaveLength(2);
        expect(artifacts[0]).toMatchObject({
            id: JIGSAW_BOARD_ARTIFACT_ID,
            kind: JIGSAW_BOARD_KIND,
            version: JIGSAW_BOARD_VERSION,
        });
        expect(artifacts[0].data).toMatchObject({
            image: JIGSAW_ARTIFACT_IMAGE_REF,
            imageSize: {width: image.width, height: image.height},
            title: expect.stringContaining('sample.jpg'),
        });
        expect(artifacts[1]).toEqual({
            id: JIGSAW_IMAGE_ARTIFACT_ID,
            kind: JIGSAW_IMAGE_KIND,
            version: JIGSAW_IMAGE_VERSION,
            fingerprintHash: artifactFingerprintHash(image),
            data: image,
        });
        expect(jigsawArtifactStore.manifest()).toHaveLength(2);
        expect(jigsawArtifactStore.serialize(JIGSAW_IMAGE_ARTIFACT_ID)?.data).toEqual(image);
        expect(currentJigsawImage()).toEqual(image);

        jigsawArtifactStore.createInitial?.();
        expect(currentJigsawImage()).toBeNull();
        expect(jigsawArtifactStore.manifest()).toHaveLength(1);

        artifacts.forEach((artifact) => jigsawArtifactStore.load(artifact));
        expect(currentJigsawBoard().image).toBe(JIGSAW_ARTIFACT_IMAGE_REF);
        expect(currentJigsawImage()).toEqual(image);

        const stock = testInitialJigsawArtifacts(12)[0];
        jigsawArtifactStore.load(stock);
        expect(currentJigsawBoard().image).toBe('stock:hue');
        expect(currentJigsawImage()).toBeNull();
    });

    it('ignores invalid uploaded image artifact data', () => {
        jigsawArtifactStore.createInitial?.();
        jigsawArtifactStore.load({
            id: JIGSAW_IMAGE_ARTIFACT_ID,
            kind: JIGSAW_IMAGE_KIND,
            version: JIGSAW_IMAGE_VERSION,
            fingerprintHash: artifactFingerprintHash({id: JIGSAW_IMAGE_ARTIFACT_ID}),
            data: {id: JIGSAW_IMAGE_ARTIFACT_ID},
        });
        expect(currentJigsawImage()).toBeNull();
        expect(isJigsawImageArtifact(testImageArtifact())).toBe(true);
        expect(
            isJigsawImageArtifact({...testImageArtifact(), dataUrl: 'data:image/png;base64,aaaa'}),
        ).toBe(false);
    });

    it('preserves catalog attribution on image artifacts', () => {
        const image = {
            ...testImageArtifact(),
            catalogAttribution: {
                title: 'Alpha Commons Image',
                credit: 'Wikimedia Contributor',
                license: 'CC BY-SA 4.0',
                sourceUrl: 'https://commons.wikimedia.org/wiki/File:Alpha.jpg',
            },
        };
        jigsawArtifactStore.load({
            id: JIGSAW_IMAGE_ARTIFACT_ID,
            kind: JIGSAW_IMAGE_KIND,
            version: JIGSAW_IMAGE_VERSION,
            fingerprintHash: artifactFingerprintHash(image),
            data: image,
        });
        expect(currentJigsawImage()).toEqual(image);
        expect(isJigsawImageArtifact(image)).toBe(true);
    });

    it('loads legacy rectangular artifacts without piece bounds', () => {
        const board = testSquareVoronoiBoard(12);
        const legacyBoard = {
            ...board,
            pieces: board.pieces.map(({bounds: _bounds, ...piece}) => piece),
        };
        jigsawArtifactStore.load({
            id: JIGSAW_BOARD_ARTIFACT_ID,
            kind: JIGSAW_BOARD_KIND,
            version: JIGSAW_BOARD_VERSION,
            fingerprintHash: artifactFingerprintHash(legacyBoard),
            data: legacyBoard,
        });
        expect(currentJigsawBoard().pieces.every((piece) => piece.bounds.width > 0)).toBe(true);
        expect(currentJigsawBoard().pieces[0].bounds).toEqual(board.pieces[0].bounds);
    });

    it('normalizes legacy mobius artifacts without orientation as vertical', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const {mobiusOrientation: _mobiusOrientation, ...legacyBoard} = board;
        jigsawArtifactStore.load({
            id: JIGSAW_BOARD_ARTIFACT_ID,
            kind: JIGSAW_BOARD_KIND,
            version: JIGSAW_BOARD_VERSION,
            fingerprintHash: artifactFingerprintHash(legacyBoard),
            data: legacyBoard,
        });
        expect(currentJigsawBoard().surface).toBe('mobius');
        expect(currentJigsawBoard().mobiusOrientation).toBe('vertical');
    });

    it('loads explicit plane surfaces as the default and rejects invalid surface values', () => {
        const board = testSquareVoronoiBoard(12);
        const explicitPlane = {...board, surface: 'plane'};
        jigsawArtifactStore.load({
            id: JIGSAW_BOARD_ARTIFACT_ID,
            kind: JIGSAW_BOARD_KIND,
            version: JIGSAW_BOARD_VERSION,
            fingerprintHash: artifactFingerprintHash(explicitPlane),
            data: explicitPlane,
        });
        expect(currentJigsawBoard().surface).toBeUndefined();

        const before = currentJigsawBoard();
        const invalidSurface = {...board, surface: 'sphere'};
        jigsawArtifactStore.load({
            id: JIGSAW_BOARD_ARTIFACT_ID,
            kind: JIGSAW_BOARD_KIND,
            version: JIGSAW_BOARD_VERSION,
            fingerprintHash: artifactFingerprintHash(invalidSurface),
            data: invalidSurface,
        });
        expect(currentJigsawBoard()).toBe(before);
    });

    it('validates full board creation options and creates matching initial artifacts', () => {
        const options = testSquareVoronoiOptions(30, {
            jitterRatio: 0.18,
            tabs: true,
            seed: 'document-init',
        });
        expect(jigsawApp.documentInit?.validate(options)).toEqual({
            success: true,
            data: {...options, imageMode: 'stock', imageStatus: 'idle'},
        });
        expect(
            jigsawApp.documentInit?.validate({...options, imageArtifact: testImageArtifact()}),
        ).toEqual({
            success: true,
            data: {
                ...options,
                imageMode: 'upload',
                imageArtifact: testImageArtifact(),
                imageStatus: 'idle',
            },
        });
        expect(
            jigsawApp.documentInit?.validate({
                ...options,
                imageMode: 'catalog',
                catalogImageId: puzzleCatalogImages[0].id,
            }).success,
        ).toBe(true);
        expect(
            jigsawApp.documentInit?.validate({
                ...options,
                imageMode: 'catalog',
                catalogImageId: 'missing',
            }).success,
        ).toBe(false);
        expect(jigsawApp.documentInit?.validate({pieceCount: 30}).success).toBe(false);
        expect(jigsawApp.documentInit?.validate({...options, imageStatus: 'loading'}).success).toBe(
            false,
        );
        expect(jigsawApp.documentInit?.validate({...options, imageStatus: 'error'}).success).toBe(
            false,
        );
        expect(
            jigsawApp.documentInit?.validate({...options, imageArtifact: {id: 'image'}}).success,
        ).toBe(false);
        expect(jigsawApp.documentInit?.validate({...options, type: 'spiral'}).success).toBe(false);
        expect(jigsawApp.documentInit?.validate({...options, shapesDown: 4}).success).toBe(true);
        expect(jigsawApp.documentInit?.validate({...options, shapesDown: 0}).success).toBe(false);
        expect(jigsawApp.documentInit?.validate({...options, shapesDown: Number.NaN}).success).toBe(
            false,
        );
        const {tabOffset: _tabOffset, ...legacyOptions} = options;
        expect(jigsawApp.documentInit?.validate(legacyOptions).success).toBe(true);
        expect(jigsawApp.documentInit?.validate({...options, tabOffset: 0}).success).toBe(true);
        expect(jigsawApp.documentInit?.validate({...options, tabOffset: 0.5}).success).toBe(true);
        expect(jigsawApp.documentInit?.validate({...options, tabOffset: 1}).success).toBe(true);
        expect(jigsawApp.documentInit?.validate({...options, tabOffset: -0.01}).success).toBe(
            false,
        );
        expect(jigsawApp.documentInit?.validate({...options, tabOffset: 1.01}).success).toBe(false);
        expect(jigsawApp.documentInit?.validate({...options, tabOffset: Number.NaN}).success).toBe(
            false,
        );
        expect(jigsawApp.documentInit?.validate({...options, surface: 'sphere'}).success).toBe(
            false,
        );
        const tessellated = defaultTessellatedJigsawBoardOptions('rhombus');
        expect(jigsawApp.documentInit?.validate(tessellated).success).toBe(true);
        expect(
            jigsawApp.documentInit?.validate({...tessellated, initialPosition: {x: -0.01, y: 0.5}})
                .success,
        ).toBe(false);
        expect(
            jigsawApp.documentInit?.validate({...tessellated, rhombusAngleDegrees: 180}).success,
        ).toBe(false);
        expect(jigsawApp.documentInit?.validate({...tessellated, paths: {red: ''}}).success).toBe(
            false,
        );
        expect(jigsawApp.documentInit?.validate({...tessellated, preset: 'missing'}).success).toBe(
            false,
        );
        expect(testInitialJigsawArtifacts(60)[0].data).toMatchObject({pieceCount: 60});
        expect(testInitialJigsawArtifacts(60, {surface: 'torus'})[0].data).toMatchObject({
            pieceCount: 60,
            surface: 'torus',
        });
        expect(
            testInitialJigsawArtifacts(60, {surface: 'mobius', mobiusOrientation: 'horizontal'})[0]
                .data,
        ).toMatchObject({
            pieceCount: 120,
            surface: 'mobius',
            mobiusOrientation: 'horizontal',
            surfaceSize: {width: 720, height: 432},
            imageSize: {width: 1440, height: 432},
        });
        expect(
            testInitialJigsawArtifacts(60, {surface: 'mobius', mobiusOrientation: 'vertical'})[0]
                .data,
        ).toMatchObject({
            pieceCount: 120,
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            surfaceSize: {width: 720, height: 432},
            imageSize: {width: 720, height: 864},
        });
        expect(
            testInitialJigsawArtifacts(30, {
                surface: 'mobius',
                imageArtifact: testImageArtifact({width: 200, height: 400}),
            })[0].data,
        ).toMatchObject({
            image: JIGSAW_ARTIFACT_IMAGE_REF,
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            surfaceSize: {width: 200, height: 200},
            imageSize: {width: 200, height: 400},
        });
        expect(
            testInitialJigsawArtifacts(30, {
                surface: 'mobius',
                imageArtifact: testImageArtifact({width: 400, height: 200}),
            })[0].data,
        ).toMatchObject({
            image: JIGSAW_ARTIFACT_IMAGE_REF,
            surface: 'mobius',
            mobiusOrientation: 'horizontal',
            surfaceSize: {width: 200, height: 200},
            imageSize: {width: 400, height: 200},
        });
        expect(
            testInitialJigsawArtifacts(30, {
                surface: 'mobius',
                imageArtifact: testImageArtifact({width: 200, height: 200}),
            })[0].data,
        ).toMatchObject({
            image: JIGSAW_ARTIFACT_IMAGE_REF,
            surface: 'mobius',
            mobiusOrientation: 'horizontal',
            surfaceSize: {width: 100, height: 200},
            imageSize: {width: 200, height: 200},
        });
        expect(
            testInitialJigsawArtifacts(60, {type: 'voronoi', jitterRatio: 0.18})[0].data,
        ).toMatchObject({
            pieceCount: 60,
            title: expect.stringContaining('Voronoi'),
        });
        expect(
            testInitialJigsawArtifacts(60, {type: 'voronoi', jitterRatio: 0.18, tabs: true})[0]
                .data,
        ).toMatchObject({
            pieceCount: 60,
            title: expect.stringContaining('tabbed Voronoi'),
        });
        expect(testInitialJigsawArtifacts(600)[0].data).toMatchObject({
            pieceCount: 600,
            imageSize: {width: 720, height: 480},
        });
        expect(testInitialJigsawArtifacts(1000)[0].data).toMatchObject({
            pieceCount: 1000,
            imageSize: {width: 720, height: 450},
        });
        const appArtifacts = jigsawApp.documentInit?.initialArtifacts?.(
            testSquareVoronoiOptions(120, {
                jitterRatio: 0.18,
                tabs: true,
            }),
        );
        expect(appArtifacts?.[0].data).toMatchObject({
            pieceCount: 120,
            imageSize: {width: 720, height: 384},
            title: expect.stringContaining('tabbed Voronoi'),
        });
    });

    it('sizes processed upload images by board options without upscaling', () => {
        expect(processedJigsawImageSize({width: 4000, height: 3000}, 'plane')).toEqual({
            width: 720,
            height: 540,
        });
        expect(processedJigsawImageSize({width: 640, height: 360}, 'plane')).toEqual({
            width: 640,
            height: 360,
        });
        expect(processedJigsawImageSize({width: 2001, height: 1001}, 'mobius')).toEqual({
            width: 720,
            height: 360,
        });
        expect(processedJigsawImageSize({width: 4000, height: 3000}, 'plane', 3000)).toEqual({
            width: 3000,
            height: 2250,
        });
        expect(processedJigsawImageSize({width: 640, height: 360}, 'plane', 3000)).toEqual({
            width: 640,
            height: 360,
        });
        expect(processedJigsawImageSize({width: 2001, height: 1001}, 'mobius', 1440)).toEqual({
            width: 1440,
            height: 720,
        });
    });

    it('resolves catalog image options to the same dimensions as final artifact setup', () => {
        const image = puzzleCatalogImages[1];
        const base = testSquareVoronoiOptions(30, {
            margin: {width: 12, color: '#123456'},
        });
        const options = boardOptionsForCatalogImage(image, base);
        const variant = catalogImageVariantForBoardOptions(image, options);
        const processed = processedJigsawImageSize(
            {width: variant.width, height: variant.height},
            options.type === 'voronoi' ? options.surface : 'plane',
            variant.targetMaxEdge,
        );
        const previewBoard = generateJigsawBoard(options);
        const [boardArtifact] = initialJigsawArtifacts({
            ...options,
            imageArtifact: testImageArtifact(processed),
        });

        expect(boardArtifact.data).toMatchObject({
            imageSize: previewBoard.imageSize,
            surfaceSize: previewBoard.surfaceSize,
        });
    });

    it('updates Mobius catalog orientation from the selected image aspect ratio', () => {
        const portrait = puzzleCatalogImages[2];
        const options = boardOptionsForCatalogImage(
            portrait,
            testSquareVoronoiOptions(30, {
                surface: 'mobius',
                mobiusOrientation: 'horizontal',
            }),
        );

        expect(options).toMatchObject({
            type: 'voronoi',
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            imageName: portrait.title,
        });
    });

    it('resets stock image options without dropping board controls', () => {
        const options = boardOptionsForStockImage({
            ...testSquareVoronoiOptions(30, {
                surface: 'mobius',
                mobiusOrientation: 'horizontal',
                imageSize: {width: 960, height: 1440},
                shapesAcross: 8,
                margin: {width: 16, color: '#123456'},
            }),
            imageName: 'Catalog image',
        });

        expect(options).toMatchObject({
            type: 'voronoi',
            surface: 'mobius',
            mobiusOrientation: 'horizontal',
            shapesAcross: 8,
            margin: {width: 16, color: '#123456'},
            imageSize: {width: 720, height: 540},
        });
        expect(options.imageName).toBeUndefined();
    });

    it('chooses higher image resolution targets for larger boards', () => {
        expect(jigsawImageTargetMaxEdgeForBoard(testSquareVoronoiOptions(9))).toBe(1440);
        expect(jigsawImageTargetMaxEdgeForBoard(testSquareVoronoiOptions(120))).toBe(2200);
        expect(jigsawImageTargetMaxEdgeForBoard(testSquareVoronoiOptions(600))).toBe(3000);
    });
});

function testImageArtifact(
    size: {width: number; height: number} = {width: 640, height: 360},
): JigsawImageArtifact {
    return {
        id: JIGSAW_IMAGE_ARTIFACT_ID,
        mimeType: 'image/jpeg',
        dataUrl: 'data:image/jpeg;base64,aaaa',
        width: size.width,
        height: size.height,
        originalName: 'sample.jpg',
    };
}

describe('jigsaw placement logic', () => {
    it('filters invalid connections', () => {
        const board = testSquareVoronoiBoard(12);
        expect(
            validConnections(board, {
                [connectionKey(0, 1)]: 1,
                [connectionKey(0, 2)]: 1,
                [connectionKey(0, 0)]: 1,
                'bad:key': 1,
                [connectionKey(1, 2)]: 0,
            }),
        ).toEqual([{key: connectionKey(0, 1), from: 0, to: 1, strength: 1}]);
    });

    it('derives completion from one connected component', () => {
        const board = testSquareVoronoiBoard(12);
        const completeState: JigsawState = {
            positions: {},
            connections: spanningTreeConnectionsForBoard(board),
        };
        const firstConnection = Object.keys(completeState.connections)[0];
        const incompleteState: JigsawState = {
            positions: {},
            connections: Object.fromEntries(
                Object.entries(completeState.connections).filter(
                    ([key]) => key !== firstConnection,
                ),
            ),
        };

        expect(validConnections(board, completeState.connections)).toHaveLength(
            board.pieces.length - 1,
        );
        expect(isJigsawPuzzleComplete(board, completeState)).toBe(true);
        expect(isJigsawPuzzleComplete(board, incompleteState)).toBe(false);
    });

    it('reports completion progress from tile and component counts', () => {
        const board = testSquareVoronoiBoard(12);
        const completeState: JigsawState = {
            positions: {},
            connections: spanningTreeConnectionsForBoard(board),
        };
        const partialState: JigsawState = {
            positions: {},
            connections: Object.fromEntries(Object.entries(completeState.connections).slice(0, 3)),
        };

        expect(jigsawCompletionStats(board, {positions: {}, connections: {}})).toEqual({
            tileCount: 12,
            componentCount: 12,
            completionRatio: 1 / 12,
        });
        expect(jigsawCompletionStats(board, partialState)).toEqual({
            tileCount: 12,
            componentCount: 9,
            completionRatio: 4 / 12,
        });
        expect(jigsawCompletionStats(board, completeState)).toEqual({
            tileCount: 12,
            componentCount: 1,
            completionRatio: 1,
        });
    });

    it('does not use solved and total connection counts as the completion predicate', () => {
        const board = testSquareVoronoiBoard(12);
        const totalConnections =
            board.pieces.reduce((sum, piece) => sum + piece.neighbors.length, 0) / 2;
        const isolatedPiece = board.pieces.length - 1;
        const paddedDisconnectedConnections: JigsawState['connections'] = {};

        for (const [from, piece] of board.pieces.entries()) {
            if (from === isolatedPiece) continue;
            for (const neighbor of piece.neighbors) {
                if (neighbor.piece === isolatedPiece) continue;
                paddedDisconnectedConnections[connectionKey(from, neighbor.piece)] = 1;
                if (
                    validConnections(board, paddedDisconnectedConnections).length ===
                    totalConnections
                )
                    break;
            }
            if (validConnections(board, paddedDisconnectedConnections).length === totalConnections)
                break;
        }

        const spanningTreeState: JigsawState = {
            positions: {},
            connections: spanningTreeConnectionsForBoard(board),
        };
        const paddedDisconnectedState: JigsawState = {
            positions: {},
            connections: paddedDisconnectedConnections,
        };

        expect(validConnections(board, spanningTreeState.connections)).not.toHaveLength(
            totalConnections,
        );
        expect(isJigsawPuzzleComplete(board, spanningTreeState)).toBe(true);
        expect(validConnections(board, paddedDisconnectedState.connections)).toHaveLength(
            totalConnections,
        );
        expect(isJigsawPuzzleComplete(board, paddedDisconnectedState)).toBe(false);
    });

    it('derives torus and mobius completion from wrapped connected components', () => {
        const torus = testSquareVoronoiBoard(12, {surface: 'torus'});
        const mobius = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const torusState: JigsawState = {
            positions: {},
            connections: spanningTreeConnectionsForBoard(torus),
        };
        const mobiusState: JigsawState = {
            positions: {},
            connections: spanningTreeConnectionsForBoard(mobius, (from, to) =>
                canonicalMobiusConnectionKey(mobius, from, to),
            ),
        };

        expect(isJigsawPuzzleComplete(torus, torusState)).toBe(true);
        expect(jigsawCompletionStats(torus, torusState).completionRatio).toBe(1);
        expect(isJigsawPuzzleComplete(mobius, mobiusState)).toBe(true);
        expect(jigsawCompletionStats(mobius, mobiusState).completionRatio).toBe(1);
    });

    it('computes weighted depths through merges and cycles', () => {
        const board = testSquareVoronoiBoard(12);
        const connections = validConnections(board, {
            [connectionKey(0, 1)]: 1,
            [connectionKey(1, 2)]: 4,
            [connectionKey(4, 5)]: 2,
            [connectionKey(5, 1)]: 3,
            [connectionKey(6, 7)]: 1,
            [connectionKey(7, 11)]: 1,
            [connectionKey(11, 10)]: 1,
            [connectionKey(10, 6)]: 1,
            [connectionKey(2, 6)]: 6,
        });
        const depths = pieceDepths(board, connections);
        expect(depths.get(0)).toBe(0);
        expect(depths.get(1)).toBe(5);
        expect(depths.get(2)).toBe(9);
        expect(depths.get(6)).toBe(15);
        expect(depths.get(7)).toBe(15);
        expect(depths.get(10)).toBe(15);
        expect(depths.get(11)).toBe(15);
    });

    it('chooses anchors by greatest weighted depth, then position version and largest index tie-break', () => {
        const board = testSquareVoronoiBoard(12);
        const connections = validConnections(board, {
            [connectionKey(0, 1)]: 1,
            [connectionKey(1, 2)]: 1,
        });
        const depths = pieceDepths(board, connections);
        expect(
            anchorPieceForComponent([0, 1, 2], {'0': {x: 0, y: 0}, '2': {x: 2, y: 0}}, depths),
        ).toBe(2);
        expect(
            anchorPieceForComponent([0, 1], {'0': {x: 0, y: 0}, '1': {x: 1, y: 0}}, new Map()),
        ).toBe(1);
        expect(
            anchorPieceForComponent(
                [0, 1],
                {'0': {x: 0, y: 0}, '1': {x: 1, y: 0}},
                new Map(),
                new Map([
                    [0, '001'],
                    [1, '002'],
                ]),
            ),
        ).toBe(1);
        expect(
            anchorPieceForComponent(
                [0, 1],
                {'0': {x: 0, y: 0}, '1': {x: 1, y: 0}},
                new Map([[1, 10]]),
                new Map([
                    [0, '002'],
                    [1, '001'],
                ]),
            ),
        ).toBe(1);
    });

    it('classifies optional outer positions by board surface', () => {
        const plane = testSquareVoronoiBoard(12);
        const torus = testSquareVoronoiBoard(12, {surface: 'torus'});
        const plain = {x: 10, y: 20};
        const outer = {x: -10, y: 40, outer: true};
        const subBoardState: JigsawState = {
            positions: {},
            connections: {},
            subBoards: {'sub-a': {name: 'Board A', createdAt: '2026-07-08T10:00:00.000Z'}},
        };

        expect(placementSpaceForPosition(plane, outer)).toBe('plane');
        expect(isOuterPosition(plane, outer)).toBe(false);
        expect(placementSpaceForPosition(torus, plain)).toBe('surface');
        expect(placementSpaceForPosition(torus, {...plain, outer: false})).toBe('surface');
        expect(placementSpaceForPosition(torus, outer)).toBe('outer');
        expect(
            placementSpaceForPosition(torus, {...outer, subBoardId: 'sub-a'}, subBoardState),
        ).toBe('subBoard');
        expect(
            placementSpaceForPosition(torus, {...outer, subBoardId: 'deleted'}, subBoardState),
        ).toBe('outer');
        expect(isOuterPosition(torus, outer)).toBe(true);
        expect(positionPoint(outer)).toEqual({x: -10, y: 40});
        expect(surfacePosition(outer)).toEqual({x: -10, y: 40});
        expect(outerPosition(plain)).toEqual({x: 10, y: 20, outer: true});
    });

    it('validates optional shared sub-board state and sorts sub-boards deterministically', () => {
        expect(initialJigsawState.subBoards).toEqual({});
        expect(validateJigsawState({positions: {}, connections: {}}).success).toBe(true);
        expect(
            validateJigsawState({
                positions: {'0': {x: 10, y: 20, subBoardId: 'sub-a'}},
                connections: {},
                subBoards: {'sub-a': {name: 'Board A', createdAt: '2026-07-08T10:00:00.000Z'}},
            }).success,
        ).toBe(true);

        const state: JigsawState = {
            positions: {},
            connections: {},
            subBoards: {
                'sub-c': {name: 'C', createdAt: '2026-07-08T10:00:01.000Z'},
                'sub-b': {name: 'B', createdAt: '2026-07-08T10:00:00.000Z'},
                'sub-a': {name: 'A', createdAt: '2026-07-08T10:00:00.000Z'},
            },
        };

        expect(subBoardsForState({positions: {}, connections: {}})).toEqual({});
        expect(sortedSubBoardEntries(state).map(([id]) => id)).toEqual(['sub-a', 'sub-b', 'sub-c']);
    });

    it('classifies valid sub-board positions and treats deleted-sub-board positions as unplaced', () => {
        const board = testSquareVoronoiBoard(12);
        const state: JigsawState = {
            positions: {
                '0': subBoardPosition('sub-a', {x: 24, y: 32}),
                '1': subBoardPosition('deleted', {x: 180, y: 32}),
            },
            connections: {},
            subBoards: {'sub-a': {name: 'Board A', createdAt: '2026-07-08T10:00:00.000Z'}},
        };

        const layout = buildPuzzleLayout(board, state);
        const projection = projectJigsawBoard(board, state);

        expect(placementSpaceForPosition(board, state.positions['0'], state)).toBe('subBoard');
        expect(layout.positions.get(0)).toEqual({x: 24, y: 32});
        expect(layout.pieceSpaces.get(0)).toBe('subBoard');
        expect(layout.pieceSubBoardIds.get(0)).toBe('sub-a');
        expect(layout.positions.has(1)).toBe(false);
        expect(unplacedPieces(board, layout)).toContain(1);
        expect(unplacedPieces(board, layout)).not.toContain(0);
        expect(projection.render.subBoards.get('sub-a')?.get(0)?.subBoardId).toBe('sub-a');
        expect(projection.render.all.has(0)).toBe(true);
        expect(projection.minimap.has(0)).toBe(false);
    });

    it.each([
        ['plane', undefined],
        ['torus', 'torus'],
        ['mobius', 'mobius'],
    ] as const)('reuses a supplied base layout for %s projections', (_label, surface) => {
        const board = testSquareVoronoiBoard(12, surface ? {surface} : undefined);
        const state: JigsawState = {
            positions: {
                '0': surface ? surfacePosition({x: 20, y: 30}) : {x: 20, y: 30},
                '1': surface ? surfacePosition({x: 200, y: 30}) : {x: 200, y: 30},
            },
            connections: {},
        };
        const layout = buildPuzzleLayout(board, state);
        const options = {
            activePieces: new Set([0]),
            activePositions: new Map([[0, {x: 32, y: 44}]]),
            activeRenderSpace: surface ? ('surface' as const) : ('outer' as const),
        };

        expect(projectJigsawBoard(board, state, {...options, layout})).toEqual(
            projectJigsawBoard(board, state, options),
        );
        const activeOnly = projectJigsawBoard(board, state, {
            ...options,
            layout,
            activeOnly: true,
        });
        expect([...activeOnly.render.all.keys()]).toEqual([0]);
        expect(activeOnly.layout).toBe(layout);
    });

    it('derives connected component positions inside the same sub-board', () => {
        const board = testSquareVoronoiBoard(12);
        const state: JigsawState = {
            positions: {'0': subBoardPosition('sub-a', {x: 20, y: 30})},
            connections: {[connectionKey(0, 1)]: 1},
            subBoards: {'sub-a': {name: 'Board A', createdAt: '2026-07-08T10:00:00.000Z'}},
        };

        const layout = buildPuzzleLayout(board, state);

        expect(layout.positions.get(0)).toEqual({x: 20, y: 30});
        expect(layout.positions.get(1)).toEqual({x: 200, y: 30});
        expect(layout.pieceSubBoardIds.get(0)).toBe('sub-a');
        expect(layout.pieceSubBoardIds.get(1)).toBe('sub-a');
    });

    it('snaps within a sub-board but not across sub-boards', () => {
        const board = testSquareVoronoiBoard(12);
        const sameBoardState: JigsawState = {
            positions: {
                '0': subBoardPosition('sub-a', {x: 20, y: 30}),
                '1': subBoardPosition('sub-a', {x: 200, y: 30}),
            },
            connections: {},
            subBoards: {'sub-a': {name: 'Board A', createdAt: '2026-07-08T10:00:00.000Z'}},
        };
        const crossBoardState: JigsawState = {
            positions: {
                '0': subBoardPosition('sub-a', {x: 20, y: 30}),
                '1': subBoardPosition('sub-b', {x: 200, y: 30}),
            },
            connections: {},
            subBoards: {
                'sub-a': {name: 'Board A', createdAt: '2026-07-08T10:00:00.000Z'},
                'sub-b': {name: 'Board B', createdAt: '2026-07-08T10:00:01.000Z'},
            },
        };

        const sameProjection = projectJigsawBoard(board, sameBoardState);
        const crossProjection = projectJigsawBoard(board, crossBoardState);

        expect(
            snapCandidates({
                board,
                layout: sameProjection.layout,
                draggedPieces: new Set([0]),
                draggedPositions: new Map([[0, {x: 20, y: 30}]]),
                allPositions: sameProjection.snap.subBoards.get('sub-a') ?? new Map(),
                snapThreshold: 2,
            }),
        ).toEqual([{from: 0, to: 1, key: connectionKey(0, 1), strength: 1}]);
        expect(
            snapCandidates({
                board,
                layout: crossProjection.layout,
                draggedPieces: new Set([0]),
                draggedPositions: new Map([[0, {x: 20, y: 30}]]),
                allPositions: crossProjection.snap.subBoards.get('sub-a') ?? new Map(),
                snapThreshold: 2,
            }),
        ).toEqual([]);
    });

    it('allows a sub-board piece dropped onto the main board to use main-board snap candidates', () => {
        const board = testSquareVoronoiBoard(12);
        const state: JigsawState = {
            positions: {
                '0': subBoardPosition('sub-a', {x: 20, y: 30}),
                '1': {x: 200, y: 30},
            },
            connections: {},
            subBoards: {'sub-a': {name: 'Board A', createdAt: '2026-07-08T10:00:00.000Z'}},
        };
        const projection = projectJigsawBoard(board, state, {
            activePieces: new Set([0]),
            activePositions: new Map([[0, {x: 20, y: 30}]]),
            activeRenderSpace: 'outer',
        });

        expect(projection.snap.plane.get(1)).toEqual({x: 200, y: 30});
        expect(
            snapCandidates({
                board,
                layout: projection.layout,
                draggedPieces: new Set([0]),
                draggedPositions: new Map([[0, {x: 20, y: 30}]]),
                allPositions: projection.snap.plane,
                snapThreshold: 2,
            }),
        ).toEqual([{from: 0, to: 1, key: connectionKey(0, 1), strength: 1}]);
    });

    it('ignores sub-board-only pieces when creating clues', () => {
        const board = testSquareVoronoiBoard(12);
        const state: JigsawState = {
            positions: {
                '0': subBoardPosition('sub-a', {x: 20, y: 30}),
                '1': subBoardPosition('sub-a', {x: 200, y: 30}),
            },
            connections: {},
            subBoards: {'sub-a': {name: 'Board A', createdAt: '2026-07-08T10:00:00.000Z'}},
        };

        expect(jigsawCluePatch({board, state, localPositions: new Map(), rng: () => 0})).toBe(null);
    });

    it('derives component positions from the selected anchor and ignores stale non-anchor positions', () => {
        const board = testSquareVoronoiBoard(12);
        const state: JigsawState = {
            positions: {
                '0': {x: 999, y: 999},
                '2': {x: 300, y: 90},
            },
            connections: {
                [connectionKey(0, 1)]: 1,
                [connectionKey(1, 2)]: 1,
            },
        };
        const layout = buildPuzzleLayout(board, state);
        expect(layout.anchors.get(layout.pieceToComponent.get(0)!)).toBe(2);
        expect(layout.positions.get(2)).toEqual({x: 300, y: 90});
        expect(layout.positions.get(1)).toEqual({x: 120, y: 90});
        expect(layout.positions.get(0)).toEqual({x: -60, y: 90});
        expect(layout.componentSpaces.get(layout.pieceToComponent.get(0)!)).toBe('plane');
        expect(layout.pieceSpaces.get(0)).toBe('plane');
    });

    it('tracks torus surface and outer component layout spaces', () => {
        const board = testSquareVoronoiBoard(12, {surface: 'torus'});
        const surfaceState: JigsawState = {
            positions: {'3': {x: 630, y: 90}},
            connections: {[connectionKey(3, 0)]: 1},
        };
        const outerState: JigsawState = {
            positions: {'3': {x: 820, y: -80, outer: true}},
            connections: {[connectionKey(3, 0)]: 1},
        };

        const surfaceLayout = buildPuzzleLayout(board, surfaceState);
        const outerLayout = buildPuzzleLayout(board, outerState);
        const surfaceComponent = surfaceLayout.pieceToComponent.get(3)!;
        const outerComponent = outerLayout.pieceToComponent.get(3)!;

        expect(surfaceLayout.componentSpaces.get(surfaceComponent)).toBe('surface');
        expect(surfaceLayout.pieceSpaces.get(0)).toBe('surface');
        expect(surfaceLayout.positions.get(0)).toEqual({x: 810, y: 90});
        expect(outerLayout.componentSpaces.get(outerComponent)).toBe('outer');
        expect(outerLayout.pieceSpaces.get(0)).toBe('outer');
        expect(outerLayout.positions.get(3)).toEqual({x: 820, y: -80});
        expect(outerLayout.positions.get(0)).toEqual({x: 1000, y: -80});
    });

    it('creates all eligible correct-neighbor snap candidates with destination-winning strength', () => {
        const board = testSquareVoronoiBoard(12);
        const state: JigsawState = {
            positions: {
                '0': {x: 0, y: 0},
                '1': {x: 180, y: 0},
                '5': {x: 180, y: 180},
            },
            connections: {[connectionKey(0, 1)]: 1},
        };
        const layout = buildPuzzleLayout(board, state);
        const draggedPieces = new Set([0, 1]);
        const draggedPositions = new Map([
            [0, {x: 0, y: 0}],
            [1, {x: 180, y: 0}],
        ]);
        const allPositions = new Map(layout.positions);
        allPositions.set(0, {x: 0, y: 0});
        allPositions.set(1, {x: 180, y: 0});
        allPositions.set(5, {x: 180, y: 180});

        const candidates = snapCandidates({
            board,
            layout,
            draggedPieces,
            draggedPositions,
            allPositions,
            snapThreshold: 2,
        });

        expect(candidates).toEqual([{from: 1, to: 5, key: connectionKey(1, 5), strength: 1}]);
        expect(connectionPatch(candidates[0])).toEqual({
            op: 'add',
            path: [
                {type: 'key', key: 'connections'},
                {type: 'key', key: connectionKey(1, 5)},
            ],
            value: 1,
        });
    });

    it('keeps the snapped-to component authoritative when a smaller component drops within snap range', () => {
        const board = testSquareVoronoiBoard(12);
        const stationaryPosition = {x: 180, y: 0};
        const droppedPosition = {x: 363, y: 0};
        const state: JigsawState = {
            positions: {'1': stationaryPosition},
            connections: {[connectionKey(0, 1)]: 1},
        };
        const positionVersions = new Map([[1, '001']]);
        const layout = buildPuzzleLayout(board, state, {positionVersions});
        const draggedPositions = new Map([[2, droppedPosition]]);
        const allPositions = new Map(layout.positions);
        allPositions.set(2, droppedPosition);

        const candidates = snapCandidates({
            board,
            layout,
            draggedPieces: new Set([2]),
            draggedPositions,
            allPositions,
            snapThreshold: 5,
        });

        expect(candidates).toEqual([{from: 2, to: 1, key: connectionKey(2, 1), strength: 1}]);

        const authorityPiece = dropAuthorityPiece({
            fallback: 2,
            draggedPositions,
            connections: candidates,
        });
        const authorityPosition =
            draggedPositions.get(authorityPiece) ?? allPositions.get(authorityPiece);
        expect(authorityPosition).toBeTruthy();
        if (!authorityPosition) return;

        const nextState: JigsawState = {
            positions: {...state.positions, [String(authorityPiece)]: authorityPosition},
            connections: {
                ...state.connections,
                [candidates[0].key]: candidates[0].strength,
            },
        };
        const nextPositionVersions = new Map(positionVersions);
        nextPositionVersions.set(authorityPiece, '002');
        const nextLayout = buildPuzzleLayout(board, nextState, {
            positionVersions: nextPositionVersions,
        });

        expect(authorityPiece).toBe(2);
        expect(nextLayout.positions.get(1)).toEqual(stationaryPosition);
        expect(nextLayout.positions.get(2)).toEqual({x: 360, y: 0});
    });

    it('uses snap edge strength to make a weighted destination component authoritative', () => {
        const board = testSquareVoronoiBoard(12);
        const stationaryAnchorPosition = {x: 1180, y: 500};
        const droppedPositions = new Map([
            [0, {x: 820, y: 323}],
            [1, {x: 1000, y: 323}],
            [2, {x: 1180, y: 323}],
        ]);
        const state: JigsawState = {
            positions: {
                '2': {x: -200, y: -200},
                '6': stationaryAnchorPosition,
            },
            connections: {
                [connectionKey(0, 1)]: 2,
                [connectionKey(1, 2)]: 5,
                [connectionKey(5, 6)]: 3,
            },
        };
        const positionVersions = new Map([
            [6, '001'],
            [2, '002'],
        ]);
        const layout = buildPuzzleLayout(board, state, {positionVersions});
        const allPositions = new Map(layout.positions);
        for (const [piece, position] of droppedPositions) allPositions.set(piece, position);

        const candidates = snapCandidates({
            board,
            layout,
            draggedPieces: new Set(droppedPositions.keys()),
            draggedPositions: droppedPositions,
            allPositions,
            snapThreshold: 5,
        });

        expect(candidates).toEqual(
            expect.arrayContaining([
                {from: 1, to: 5, key: connectionKey(1, 5), strength: 6},
                {from: 2, to: 6, key: connectionKey(2, 6), strength: 1},
            ]),
        );

        const nextState: JigsawState = {
            positions: {...state.positions, '2': droppedPositions.get(2)!},
            connections: {
                ...state.connections,
                ...Object.fromEntries(
                    candidates.map((candidate) => [candidate.key, candidate.strength]),
                ),
            },
        };
        const nextPositionVersions = new Map(positionVersions);
        nextPositionVersions.set(2, '003');
        const nextLayout = buildPuzzleLayout(board, nextState, {
            positionVersions: nextPositionVersions,
        });

        expect(nextLayout.anchors.get(nextLayout.pieceToComponent.get(2)!)).toBe(6);
        expect(nextLayout.positions.get(6)).toEqual(stationaryAnchorPosition);
        expect(nextLayout.positions.get(5)).toEqual({x: 1000, y: 500});
        expect(nextLayout.positions.get(1)).toEqual({x: 1000, y: 320});
        expect(nextLayout.positions.get(2)).toEqual({x: 1180, y: 320});
    });

    it('creates a clue from locally staged plane pieces', () => {
        const board = testSquareVoronoiBoard(12);
        const neighbor = board.pieces[0].neighbors[0];
        expect(neighbor).toBeTruthy();
        if (!neighbor) return;

        const result = jigsawCluePatch({
            board,
            state: {positions: {}, connections: {}},
            localPositions: new Map([
                [0, {x: 0, y: 0}],
                [neighbor.piece, {x: 800, y: 200}],
            ]),
            rng: () => 0,
        });

        expect(result?.connection).toEqual({
            from: 0,
            to: neighbor.piece,
            key: connectionKey(0, neighbor.piece),
            strength: 1,
        });
        expect(result?.patches).toHaveLength(2);
        expect(result?.patches[0]).toMatchObject({
            op: 'add',
            path: [
                {type: 'key', key: 'positions'},
                {type: 'key', key: '0'},
            ],
        });
        expect(result?.patches[1]).toEqual(connectionPatch(result!.connection));
        expect(result?.movedPieces).toEqual(new Set([0]));
        expect(result?.snappedPieces.has(0)).toBe(true);
        expect(result?.snappedPieces.has(neighbor.piece)).toBe(true);
    });

    it('adds only a connection clue for already persisted components', () => {
        const board = testSquareVoronoiBoard(12);
        const neighbor = board.pieces[0].neighbors[0];
        expect(neighbor).toBeTruthy();
        if (!neighbor) return;
        const result = jigsawCluePatch({
            board,
            state: {
                positions: {
                    '0': {x: 90, y: 90},
                    [String(neighbor.piece)]: {x: 400, y: 220},
                },
                connections: {},
            },
            localPositions: new Map(),
            rng: () => 0,
        });

        expect(result?.patches).toEqual([connectionPatch(result!.connection)]);
        expect(result?.movedPieces).toEqual(new Set());
    });

    it('skips existing and same-component clue connections', () => {
        const board = testSquareVoronoiBoard(12);
        const neighbor = board.pieces[0].neighbors[0];
        expect(neighbor).toBeTruthy();
        if (!neighbor) return;

        expect(
            jigsawCluePatch({
                board,
                state: {
                    positions: {
                        '0': {x: 90, y: 90},
                        [String(neighbor.piece)]: {x: 270, y: 90},
                    },
                    connections: {[connectionKey(0, neighbor.piece)]: 1},
                },
                localPositions: new Map(),
                rng: () => 0,
            }),
        ).toBe(null);
    });

    it('returns no clue for a fully connected board', () => {
        const board = testSquareVoronoiBoard(12);
        const positions = Object.fromEntries(
            board.pieces.map((piece, index) => [String(index), piece.center]),
        );
        const connections: JigsawState['connections'] = {};
        board.pieces.forEach((piece, from) => {
            piece.neighbors.forEach((neighbor) => {
                connections[connectionKey(from, neighbor.piece)] = 1;
            });
        });

        expect(
            jigsawCluePatch({
                board,
                state: {positions, connections},
                localPositions: new Map(),
                rng: () => 0,
            }),
        ).toBe(null);
    });

    it('stores local-only torus clues in outer space', () => {
        const board = testSquareVoronoiBoard(12, {surface: 'torus'});
        const neighbor = board.pieces[0].neighbors[0];
        expect(neighbor).toBeTruthy();
        if (!neighbor) return;

        const result = jigsawCluePatch({
            board,
            state: {positions: {}, connections: {}},
            localPositions: new Map([
                [0, {x: -120, y: 90}],
                [neighbor.piece, {x: 820, y: -80}],
            ]),
            rng: () => 0,
        });

        expect(result?.connection.key).toBe(connectionKey(0, neighbor.piece));
        expect(result?.patches[0]).toMatchObject({
            op: 'add',
            path: [
                {type: 'key', key: 'positions'},
                {type: 'key', key: '0'},
            ],
            value: expect.objectContaining({outer: true}),
        });
    });

    it('uses canonical mobius clue connection keys', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const result = jigsawCluePatch({
            board,
            state: {positions: {}, connections: {}},
            localPositions: new Map([
                [15, {x: 630, y: 630}],
                [14, {x: 450, y: 630}],
            ]),
            rng: () => 0,
        });

        expect(result?.connection.key).toBe(
            result
                ? canonicalMobiusConnectionKey(board, result.connection.from, result.connection.to)
                : undefined,
        );
        expect([connectionKey(0, 1), connectionKey(1, 0)]).toContain(result?.connection.key);
    });

    it('creates snap candidates across square Voronoi torus seams', () => {
        const board = testSquareVoronoiBoard(12, {surface: 'torus'});
        const state: JigsawState = {
            positions: {
                '3': {x: 630, y: 90},
                '0': {x: 810, y: 90},
            },
            connections: {},
        };
        const layout = buildPuzzleLayout(board, state);
        const draggedPositions = new Map([[3, {x: 630, y: 90}]]);
        const allPositions = new Map([
            [3, {x: 630, y: 90}],
            [0, {x: 810, y: 90}],
        ]);

        expect(
            snapCandidates({
                board,
                layout,
                draggedPieces: new Set([3]),
                draggedPositions,
                allPositions,
                snapThreshold: 2,
            }),
        ).toEqual([{from: 3, to: 0, key: connectionKey(3, 0), strength: 1}]);
    });

    it('lays out square Voronoi torus seam components as an unwrapped embedding', () => {
        const board = testSquareVoronoiBoard(12, {surface: 'torus'});
        const state: JigsawState = {
            positions: {'3': {x: 630, y: 90}},
            connections: {[connectionKey(3, 0)]: 1},
        };
        const layout = buildPuzzleLayout(board, state);

        expect(layout.positions.get(3)).toEqual({x: 630, y: 90});
        expect(layout.positions.get(0)).toEqual({x: 810, y: 90});
    });

    it('derives mobius paired positions from a concrete authority', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {'0': {x: 90, y: 90}},
            connections: {},
        };
        const layout = buildPuzzleLayout(board, state);

        expect(pairedPiece(board, 0)).toBe(15);
        expect(mobiusPairPosition(board, 0, {x: 90, y: 90})).toEqual({x: 630, y: 630});
        expect(layout.positions.get(0)).toEqual({x: 90, y: 90});
        expect(layout.positions.get(15)).toEqual({x: 630, y: 630});
        expect(layout.pieceSpaces.get(15)).toBe('surface');
    });

    it('derives horizontal mobius paired positions and canonical surface points', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'horizontal',
        });
        const surfaceSize = surfaceSizeForBoard(board);
        const state: JigsawState = {
            positions: {'0': {x: 90, y: 90}},
            connections: {},
        };
        const layout = buildPuzzleLayout(board, state);

        expect(board.mobiusOrientation).toBe('horizontal');
        expect(pairedPiece(board, 0)).toBe(14);
        expect(mobiusPairPosition(board, 0, {x: 90, y: 90})).toEqual({x: 810, y: 450});
        expect(layout.positions.get(0)).toEqual({x: 90, y: 90});
        expect(layout.positions.get(14)).toEqual({x: 810, y: 450});
        expect(canonicalMobiusPoint({x: 1500, y: -10}, surfaceSize, 'horizontal')).toEqual({
            x: 60,
            y: 0,
        });
        expect(
            mobiusDistance({x: 730, y: 100}, {x: 10, y: 440}, surfaceSize, 'horizontal'),
        ).toBeCloseTo(0);
    });

    it('derives paired mobius positions from the paired side as authority', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {'15': {x: 630, y: 630}},
            connections: {},
        };
        const layout = buildPuzzleLayout(board, state);

        expect(layout.positions.get(15)).toEqual({x: 630, y: 630});
        expect(layout.positions.get(0)).toEqual({x: 90, y: 90});
    });

    it('derives virtual mobius paired connections without reversing direction', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const explicit = validConnections(board, {[connectionKey(0, 1)]: 1});
        const effective = effectiveConnections(board, explicit);

        expect(effective).toEqual([
            {from: 0, to: 1, key: connectionKey(0, 1), strength: 1},
            {from: 15, to: 14, key: connectionKey(15, 14), strength: 1},
        ]);
    });

    it('lays out mobius paired components from canonical connections', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const layout = buildPuzzleLayout(board, {
            positions: {'0': {x: 90, y: 90}},
            connections: {[connectionKey(0, 1)]: 1},
        });

        expect(layout.positions.get(0)).toEqual({x: 90, y: 90});
        expect(layout.positions.get(1)).toEqual({x: 270, y: 90});
        expect(layout.positions.get(15)).toEqual({x: 630, y: 630});
        expect(layout.positions.get(14)).toEqual({x: 450, y: 630});
    });

    it('horizontally locks mobius components that traverse the full loop', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const layout = buildPuzzleLayout(board, {
            positions: {'0': {x: 120, y: 90}},
            connections: {
                [connectionKey(0, 20)]: 1,
                [connectionKey(20, 16)]: 1,
                [connectionKey(16, 12)]: 1,
                [connectionKey(12, 13)]: 1,
                [connectionKey(13, 14)]: 1,
                [connectionKey(14, 15)]: 1,
            },
        });

        expect(layout.positions.get(0)?.x).toBeCloseTo(90);
        expect(layout.positions.get(15)?.x).toBeCloseTo(630);
    });

    it('keeps full-loop mobius drag positions horizontally locked while preserving y movement', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const locked = horizontallyLockedMobiusLoopPositions(
            board,
            new Map([
                [0, {x: 130, y: 140}],
                [15, {x: 670, y: 680}],
            ]),
        );

        expect(locked.get(0)?.x).toBeCloseTo(90);
        expect(locked.get(15)?.x).toBeCloseTo(630);
        expect(locked.get(0)?.y).toBe(140);
        expect(locked.get(15)?.y).toBe(680);
    });

    it('projects paired mobius surface drag positions and dragged pieces', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const projection = projectJigsawDrag({
            board,
            connections: [],
            component: [0],
            anchor: 0,
            pointer: {x: 90, y: 90},
            pointerOffset: {x: 0, y: 0},
            pieceOffsets: new Map([[0, {x: 0, y: 0}]]),
            space: 'surface',
        });

        expect(projection.positions.get(0)).toEqual({x: 90, y: 90});
        expect(projection.positions.get(15)).toEqual(mobiusPairPosition(board, 0, {x: 90, y: 90}));
        expect(Array.from(projection.draggedPieces).sort((a, b) => a - b)).toEqual([0, 15]);
        expect(projection.snapSpace).toBe('surface');
    });

    it('projects outer drags without adding hidden mobius paired pieces', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const projection = projectJigsawDrag({
            board,
            connections: [],
            component: [0],
            anchor: 0,
            pointer: {x: 200, y: -80},
            pointerOffset: {x: 0, y: 0},
            pieceOffsets: new Map([[0, {x: 0, y: 0}]]),
            space: 'outer',
        });

        expect(projection.positions.get(0)).toEqual(outerPosition({x: 200, y: -80}));
        expect(projection.positions.has(15)).toBe(false);
        expect(Array.from(projection.draggedPieces)).toEqual([0]);
        expect(projection.snapSpace).toBe('outer');
    });

    it('chooses mirrored mobius drop authority when a mirrored snap wins', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });

        expect(
            dropAuthorityPiece({
                fallback: 0,
                draggedPositions: new Map([[15, {x: 630, y: 630}]]),
                connections: [{from: 15, to: 14}],
            }),
        ).toBe(15);
        expect(jigsawDragRenderSpace('surface', 'outer')).toBe('outer');
        expect(jigsawDragRenderSpace('outer', 'surface')).toBe('outer');
    });

    it('renders outer paired mobius pieces when both sides are in the same component', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {'0': outerPosition({x: 120, y: -80})},
            connections: {
                [connectionKey(0, 20)]: 1,
                [connectionKey(20, 16)]: 1,
                [connectionKey(16, 12)]: 1,
                [connectionKey(12, 13)]: 1,
                [connectionKey(13, 14)]: 1,
                [connectionKey(14, 15)]: 1,
            },
        };
        const layout = buildPuzzleLayout(board, state);

        expect(layout.pieceToComponent.get(0)).toBe(layout.pieceToComponent.get(15));
        expect(layout.positions.has(0)).toBe(true);
        expect(layout.positions.has(15)).toBe(true);
        expect(layout.pieceSpaces.get(0)).toBe('outer');
        expect(layout.pieceSpaces.get(15)).toBe('outer');
        expect(shouldRenderLayoutPiece(board, layout, 0, state.positions, undefined)).toBe(true);
        expect(shouldRenderLayoutPiece(board, layout, 15, state.positions, undefined)).toBe(true);
    });

    it('keeps a dropped outer mobius full-loop column visually connected', () => {
        const board = testSquareVoronoiBoard(9, {surface: 'mobius', mobiusOrientation: 'vertical'});
        const state: JigsawState = {
            positions: {'1': outerPosition({x: 300, y: -120})},
            connections: {
                [connectionKey(1, 4)]: 1,
                [connectionKey(4, 7)]: 1,
                [connectionKey(7, 10)]: 1,
                [connectionKey(10, 13)]: 1,
                [connectionKey(13, 16)]: 1,
            },
        };
        const layout = buildPuzzleLayout(board, state);

        for (const [from, to] of [
            [1, 4],
            [4, 7],
            [7, 10],
            [10, 13],
            [13, 16],
        ] as const) {
            const fromPosition = layout.positions.get(from);
            const toPosition = layout.positions.get(to);
            const relation = board.pieces[from].neighbors.find((neighbor) => neighbor.piece === to);
            expect(fromPosition).toBeTruthy();
            expect(toPosition).toBeTruthy();
            expect(relation).toBeTruthy();
            expect((toPosition?.x ?? 0) - (fromPosition?.x ?? 0)).toBeCloseTo(
                relation?.offset.x ?? 0,
            );
            expect((toPosition?.y ?? 0) - (fromPosition?.y ?? 0)).toBeCloseTo(
                relation?.offset.y ?? 0,
            );
        }
    });

    it('snaps a dropped 3x3 mobius middle column to its derived paired side', () => {
        const board = testSquareVoronoiBoard(9, {surface: 'mobius', mobiusOrientation: 'vertical'});
        const state: JigsawState = {
            positions: {'1': outerPosition({x: 300, y: -120})},
            connections: {
                [connectionKey(1, 4)]: 1,
                [connectionKey(4, 7)]: 1,
            },
        };
        const layout = buildPuzzleLayout(board, state);
        const frontColumn = positionsForComponent(
            board,
            [1, 4, 7],
            1,
            board.pieces[1].center,
            layout.connections,
        );
        const draggedPositions = new Map(frontColumn);
        for (const piece of [1, 4, 7]) {
            const position = draggedPositions.get(piece);
            if (position)
                draggedPositions.set(
                    pairedPiece(board, piece)!,
                    mobiusPairPosition(board, piece, position),
                );
        }

        expect(
            snapCandidates({
                board,
                layout,
                draggedPieces: new Set(draggedPositions.keys()),
                draggedPositions,
                allPositions: new Map(draggedPositions),
                snapThreshold: 2,
            }),
        ).toContainEqual({from: 7, to: 10, key: connectionKey(7, 10), strength: 1});
    });

    it('keeps a dragged mobius mirror until the source piece is fully outside the board', () => {
        const board = testSquareVoronoiBoard(9, {surface: 'mobius', mobiusOrientation: 'vertical'});
        const surfaceSize = surfaceSizeForBoard(board);
        const draggedPieces = new Set([1]);

        const paired = pairedPiece(board, 1);
        expect(paired).not.toBeNull();

        expect(
            draggedMobiusPairsOutsideSurface(
                board,
                draggedPieces,
                new Map([[1, {x: -100, y: board.pieces[1].center.y}]]),
                surfaceSize,
            ),
        ).toEqual(new Set());
        expect(
            draggedMobiusPairsOutsideSurface(
                board,
                draggedPieces,
                new Map([[1, {x: -200, y: board.pieces[1].center.y}]]),
                surfaceSize,
            ),
        ).toEqual(new Set([paired]));
    });

    it('renders connected outer mobius pieces without rendering their paired counterpart outside', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {'0': outerPosition({x: 200, y: -80})},
            connections: {[connectionKey(0, 1)]: 1},
        };
        const layout = buildPuzzleLayout(board, state);

        expect(layout.positions.get(0)).toEqual({x: 200, y: -80});
        expect(layout.positions.get(1)).toEqual({x: 380, y: -80});
        expect(layout.positions.has(15)).toBe(false);
        expect(layout.positions.has(14)).toBe(false);
        expect(shouldRenderLayoutPiece(board, layout, 0, state.positions, undefined)).toBe(true);
        expect(shouldRenderLayoutPiece(board, layout, 1, state.positions, undefined)).toBe(true);
        expect(shouldRenderLayoutPiece(board, layout, 14, state.positions, undefined)).toBe(false);
        expect(shouldRenderLayoutPiece(board, layout, 15, state.positions, undefined)).toBe(false);
    });

    it('canonicalizes mobius paired connection keys', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });

        expect(canonicalMobiusConnectionKey(board, 0, 1)).toBe(connectionKey(0, 1));
        expect(canonicalMobiusConnectionKey(board, 15, 14)).toBe(connectionKey(0, 1));
    });

    it('suppresses mobius paired render positions when the authority is outer', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const layout = buildPuzzleLayout(board, {
            positions: {'0': outerPosition({x: 200, y: -80})},
            connections: {},
        });

        expect(layout.positions.get(0)).toEqual({x: 200, y: -80});
        expect(layout.pieceSpaces.get(0)).toBe('outer');
        expect(layout.positions.has(15)).toBe(false);
    });

    it('only stages one unplaced mobius representative per pair', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const layout = buildPuzzleLayout(board, {positions: {}, connections: {}});
        const unplaced = unplacedPieces(board, layout);

        expect(unplaced).toHaveLength(12);
        expect(unplaced).toContain(0);
        expect(unplaced).not.toContain(15);
    });

    it('chooses local display sides for unplaced mobius pairs', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const layout = buildPuzzleLayout(board, {positions: {}, connections: {}});
        const representatives = unplacedPieces(board, layout);
        const displayed = localUnplacedDisplayPieces(board, representatives, 1);
        const displayedSet = new Set(displayed);
        const representativeSet = new Set(representatives);

        expect(displayed).toHaveLength(representatives.length);
        for (const representative of representatives) {
            const paired = pairedPiece(board, representative);
            expect(paired).not.toBeNull();
            if (paired === null) continue;
            expect(displayedSet.has(representative) || displayedSet.has(paired)).toBe(true);
            expect(displayedSet.has(representative) && displayedSet.has(paired)).toBe(false);
        }
        const mirroredCount = displayed.filter((piece) => !representativeSet.has(piece)).length;
        expect(mirroredCount).toBeGreaterThan(0);
        expect(mirroredCount).toBeLessThan(displayed.length);
    });

    it('varies local mobius display sides by shuffle seed', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const representatives = unplacedPieces(
            board,
            buildPuzzleLayout(board, {positions: {}, connections: {}}),
        );
        const choices = new Set(
            Array.from({length: 8}, (_value, seed) =>
                localUnplacedDisplayPieces(board, representatives, seed).join(','),
            ),
        );

        expect(choices.size).toBeGreaterThan(1);
        expect(localUnplacedDisplayPieces(testSquareVoronoiBoard(12), [0, 1, 2], 3)).toEqual([
            0, 1, 2,
        ]);
    });

    it('treats paired-side local mobius pieces as unplaced render targets', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const layout = buildPuzzleLayout(board, {positions: {}, connections: {}});
        const [representative] = unplacedPieces(board, layout);
        const paired = pairedPiece(board, representative);
        expect(paired).not.toBeNull();
        if (paired === null) return;

        const position = {x: -80, y: 120};
        const projection = projectJigsawBoard(
            board,
            {positions: {}, connections: {}},
            {
                localPositions: new Map([[paired, position]]),
            },
        );

        expect(unplacedPieceIsAvailable(board, layout, representative)).toBe(true);
        expect(unplacedPieceIsAvailable(board, layout, paired)).toBe(true);
        expect(projection.render.unplaced.get(paired)?.position).toEqual(position);
        expect(projection.render.unplaced.has(representative)).toBe(false);
        expect(projection.minimap.get(paired)).toEqual(position);
        expect(projection.snap.outer.get(paired)).toEqual(position);
    });

    it('does not stage a paired mobius mate when either side is placed outer', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const layout = buildPuzzleLayout(board, {
            positions: {'0': outerPosition({x: 200, y: -80})},
            connections: {},
        });
        const unplaced = unplacedPieces(board, layout);

        expect(unplaced).not.toContain(0);
        expect(unplaced).not.toContain(15);
        expect(unplacedPieceIsAvailable(board, layout, 0)).toBe(false);
        expect(unplacedPieceIsAvailable(board, layout, 15)).toBe(false);
    });

    it('uses position versions to choose mobius pair authority', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const layout = buildPuzzleLayout(
            board,
            {
                positions: {
                    '0': {x: 90, y: 90},
                    '15': {x: 500, y: 620},
                },
                connections: {},
            },
            {
                positionVersions: new Map([
                    [0, '001'],
                    [15, '002'],
                ]),
            },
        );

        expect(layout.positions.get(15)).toEqual({x: 500, y: 620});
        expect(layout.positions.get(0)).toEqual({x: 220, y: 80});
    });

    it('renders a surface mobius authority and its derived pair at rest', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {'0': {x: 90, y: 90}},
            connections: {},
        };
        const layout = buildPuzzleLayout(board, state);

        expect(layout.positions.get(0)).toEqual({x: 90, y: 90});
        expect(layout.positions.get(15)).toEqual({x: 630, y: 630});
        expect(shouldRenderLayoutPiece(board, layout, 0, state.positions, undefined)).toBe(true);
        expect(shouldRenderLayoutPiece(board, layout, 15, state.positions, undefined)).toBe(true);
    });

    it('renders the older mobius paired side from the newer surface authority', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {
                '0': {x: 90, y: 90},
                '15': {x: 500, y: 620},
            },
            connections: {},
        };
        const positionVersions = new Map([
            [0, '001'],
            [15, '002'],
        ]);
        const layout = buildPuzzleLayout(board, state, {positionVersions});

        expect(layout.positions.get(15)).toEqual({x: 500, y: 620});
        expect(layout.positions.get(0)).toEqual({x: 220, y: 80});
        expect(shouldRenderLayoutPiece(board, layout, 0, state.positions, positionVersions)).toBe(
            true,
        );
        expect(shouldRenderLayoutPiece(board, layout, 15, state.positions, positionVersions)).toBe(
            true,
        );
    });

    it('ignores the stale paired position after moving the mirror side across the top border', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const mirrorMovedPosition = {x: 630, y: 20};
        const staleOriginalPosition = {x: 90, y: 90};
        const state: JigsawState = {
            positions: {
                '0': staleOriginalPosition,
                '15': mirrorMovedPosition,
            },
            connections: {},
        };
        const layout = buildPuzzleLayout(board, state);

        expect(layout.positions.get(15)).toEqual(mirrorMovedPosition);
        expect(layout.positions.get(0)).toEqual(mobiusPairPosition(board, 15, mirrorMovedPosition));
        expect(layout.positions.get(0)).not.toEqual(staleOriginalPosition);
    });

    it('uses connected component versions to choose mobius pair authority', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {
                '0': {x: 90, y: 90},
                '14': {x: 520, y: 650},
            },
            connections: {
                [connectionKey(0, 1)]: 1,
            },
        };
        const positionVersions = new Map([
            [0, '001'],
            [14, '002'],
        ]);
        const layout = buildPuzzleLayout(board, state, {positionVersions});
        const authoritativeMate = layout.positions.get(15);
        expect(authoritativeMate).toBeTruthy();
        if (!authoritativeMate) return;

        expect(layout.positions.get(0)).toEqual(mobiusPairPosition(board, 15, authoritativeMate));
        expect(layout.positions.get(0)).not.toEqual({x: 90, y: 90});
        expect(shouldRenderLayoutPiece(board, layout, 0, state.positions, positionVersions)).toBe(
            true,
        );
        expect(shouldRenderLayoutPiece(board, layout, 15, state.positions, positionVersions)).toBe(
            true,
        );
    });

    it('uses newer outer mobius pair authority to suppress the paired piece', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {
                '0': {x: 90, y: 90},
                '15': outerPosition({x: 500, y: -80}),
            },
            connections: {},
        };
        const positionVersions = new Map([
            [0, '001'],
            [15, '002'],
        ]);
        const layout = buildPuzzleLayout(board, state, {positionVersions});

        expect(layout.positions.has(0)).toBe(false);
        expect(layout.positions.get(15)).toEqual({x: 500, y: -80});
        expect(layout.pieceSpaces.get(15)).toBe('outer');
        expect(shouldRenderLayoutPiece(board, layout, 0, state.positions, positionVersions)).toBe(
            false,
        );
        expect(shouldRenderLayoutPiece(board, layout, 15, state.positions, positionVersions)).toBe(
            true,
        );
    });

    it('keeps visible mobius surface pieces available to surface snap search', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {'0': {x: 90, y: 90}},
            connections: {},
        };
        const layout = buildPuzzleLayout(board, state);
        const snapPositions = positionsForSnap({
            board,
            layout,
            localPositions: new Map(),
            space: 'surface',
            persistedPositions: state.positions,
        });

        expect(shouldRenderLayoutPiece(board, layout, 0, state.positions, undefined)).toBe(true);
        expect(shouldRenderLayoutPiece(board, layout, 15, state.positions, undefined)).toBe(true);
        expect(snapPositions.has(0)).toBe(true);
        expect(snapPositions.has(15)).toBe(true);
    });

    it('keeps visible mobius outer component pieces available to outer snap search', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {'0': outerPosition({x: 200, y: -80})},
            connections: {[connectionKey(0, 1)]: 1},
        };
        const layout = buildPuzzleLayout(board, state);
        const snapPositions = positionsForSnap({
            board,
            layout,
            localPositions: new Map(),
            space: 'outer',
            persistedPositions: state.positions,
        });

        expect(shouldRenderLayoutPiece(board, layout, 0, state.positions, undefined)).toBe(true);
        expect(shouldRenderLayoutPiece(board, layout, 1, state.positions, undefined)).toBe(true);
        expect(snapPositions.has(0)).toBe(true);
        expect(snapPositions.has(1)).toBe(true);
    });

    it('does not snap to suppressed mobius paired mates', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {'0': outerPosition({x: 200, y: -80})},
            connections: {[connectionKey(0, 1)]: 1},
        };
        const layout = buildPuzzleLayout(board, state);
        const snapPositions = positionsForSnap({
            board,
            layout,
            localPositions: new Map(),
            space: 'outer',
            persistedPositions: state.positions,
        });

        expect(shouldRenderLayoutPiece(board, layout, 14, state.positions, undefined)).toBe(false);
        expect(shouldRenderLayoutPiece(board, layout, 15, state.positions, undefined)).toBe(false);
        expect(snapPositions.has(14)).toBe(false);
        expect(snapPositions.has(15)).toBe(false);
    });

    it('keeps local unplaced surface-board pieces available to snap search', () => {
        const board = testSquareVoronoiBoard(12, {surface: 'torus'});
        const state: JigsawState = {positions: {}, connections: {}};
        const layout = buildPuzzleLayout(board, state);
        const localPositions = new Map([[0, {x: -80, y: 120}]]);

        expect(
            positionsForSnap({
                board,
                layout,
                localPositions,
                space: 'surface',
                persistedPositions: state.positions,
            }).get(0),
        ).toEqual({x: -80, y: 120});
        expect(
            positionsForSnap({
                board,
                layout,
                localPositions,
                space: 'outer',
                persistedPositions: state.positions,
            }).get(0),
        ).toEqual({x: -80, y: 120});
    });

    it('projects render and snap positions from the same visible pieces', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {'0': outerPosition({x: 200, y: -80})},
            connections: {[connectionKey(0, 1)]: 1},
        };
        const localPositions = new Map([[2, {x: -80, y: 120}]]);
        const projection = projectJigsawBoard(board, state, {localPositions});

        expect(Array.from(projection.render.outerPlaced.keys()).sort((a, b) => a - b)).toEqual([
            0, 1,
        ]);
        expect(Array.from(projection.render.unplaced.keys())).toEqual([2]);
        expect(Array.from(projection.snap.outer.keys()).sort((a, b) => a - b)).toEqual([0, 1, 2]);
        expect(projection.snap.outer.has(14)).toBe(false);
        expect(projection.snap.outer.has(15)).toBe(false);
    });

    it('projects mobius surface mates as both visible and snappable', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {'0': {x: 90, y: 90}},
            connections: {},
        };
        const projection = projectJigsawBoard(board, state);

        expect(Array.from(projection.render.surface.keys()).sort((a, b) => a - b)).toEqual([0, 15]);
        expect(Array.from(projection.snap.surface.keys()).sort((a, b) => a - b)).toEqual([0, 15]);
        expect(projection.render.surface.get(15)?.derived).toBe(true);
    });

    it('does not use unconnected physical torus neighbors when laying out a component', () => {
        const board = testSquareVoronoiBoard(12, {surface: 'torus'});
        const state: JigsawState = {
            positions: {'3': {x: 630, y: 90}},
            connections: {
                [connectionKey(3, 0)]: 1,
                [connectionKey(0, 1)]: 1,
                [connectionKey(1, 2)]: 1,
            },
        };
        const layout = buildPuzzleLayout(board, state);

        expect(layout.positions.get(0)).toEqual({x: 810, y: 90});
        expect(layout.positions.get(1)).toEqual({x: 990, y: 90});
        expect(layout.positions.get(2)).toEqual({x: 1170, y: 90});
    });

    it('canonicalizes torus positions and finds nearest equivalent drag points', () => {
        const size = {width: 720, height: 540};

        expect(positiveModulo(-1, size.width)).toBe(719);
        expect(canonicalTorusPoint({x: -20, y: 560}, size)).toEqual({x: 700, y: 20});
        expect(nearestEquivalentPoint({x: 5, y: 538}, {x: 715, y: 2}, size)).toEqual({
            x: 725,
            y: -2,
        });
        expect(wrappedDistance({x: 719, y: 2}, {x: 1, y: 538}, size)).toBeCloseTo(Math.hypot(2, 4));
    });

    it('canonicalizes mobius paired snap candidates from the paired side', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {
                '15': {x: 630, y: 630},
                '14': {x: 450, y: 630},
            },
            connections: {},
        };
        const layout = buildPuzzleLayout(board, state);
        const draggedPositions = new Map([[15, {x: 630, y: 630}]]);
        const allPositions = new Map([
            [15, {x: 630, y: 630}],
            [14, {x: 450, y: 630}],
        ]);

        expect(
            snapCandidates({
                board,
                layout,
                draggedPieces: new Set([15]),
                draggedPositions,
                allPositions,
                snapThreshold: 2,
            }),
        ).toEqual([{from: 15, to: 14, key: connectionKey(0, 1), strength: 1}]);
    });

    it('deduplicates mobius snap candidates with the same canonical paired key', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const layout = buildPuzzleLayout(board, {positions: {}, connections: {}});
        const draggedPositions = new Map([
            [0, {x: 90, y: 90}],
            [15, {x: 630, y: 630}],
        ]);
        const allPositions = new Map([
            [0, {x: 90, y: 90}],
            [1, {x: 270, y: 90}],
            [15, {x: 630, y: 630}],
            [14, {x: 450, y: 630}],
        ]);

        expect(
            snapCandidates({
                board,
                layout,
                draggedPieces: new Set([0, 15]),
                draggedPositions,
                allPositions,
                snapThreshold: 2,
            }),
        ).toEqual([{from: 0, to: 1, key: connectionKey(0, 1), strength: 1}]);
    });

    it('checks mirrored drag positions for mobius snap candidates', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const layout = buildPuzzleLayout(board, {positions: {}, connections: {}});
        const draggedPositions = new Map([
            [0, {x: 90, y: 90}],
            [15, {x: 630, y: 630}],
        ]);
        const allPositions = new Map([
            [0, {x: 90, y: 90}],
            [15, {x: 630, y: 630}],
            [14, {x: 450, y: 630}],
        ]);

        expect(
            snapCandidates({
                board,
                layout,
                draggedPieces: new Set([0, 15]),
                draggedPositions,
                allPositions,
                snapThreshold: 2,
            }),
        ).toEqual([{from: 15, to: 14, key: connectionKey(0, 1), strength: 1}]);
    });

    it('uses ordinary offsets for paired mobius snap candidates', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const state: JigsawState = {
            positions: {
                '0': {x: 90, y: 90},
                '1': {x: 270, y: 90},
            },
            connections: {},
        };
        const layout = buildPuzzleLayout(board, state);
        const draggedPositions = new Map([[0, {x: 90, y: 90}]]);
        const allPositions = new Map([
            [0, {x: 90, y: 90}],
            [1, {x: 270, y: 90}],
        ]);

        expect(
            snapCandidates({
                board,
                layout,
                draggedPieces: new Set([0]),
                draggedPositions,
                allPositions,
                snapThreshold: 2,
            }),
        ).toEqual([{from: 0, to: 1, key: connectionKey(0, 1), strength: 1}]);
    });

    it.each([
        [
            'square Voronoi',
            testSquareVoronoiBoard(12, {surface: 'mobius', mobiusOrientation: 'vertical'}),
        ],
        [
            'tabbed square Voronoi',
            testSquareVoronoiBoard(12, {
                surface: 'mobius',
                mobiusOrientation: 'vertical',
                tabs: true,
                seed: 'mobius-seams',
            }),
        ],
    ])('connects all top/bottom %s mobius loop pairs in both directions', (_name, board) => {
        const visible = gridForTestPieceCount(12);
        const bottomRow = visible.rows * 2 - 1;

        for (let col = 0; col < visible.cols; col++) {
            const top = col;
            const bottom = bottomRow * visible.cols + col;
            expectMobiusLoopRelation(board, bottom, top);
            expectMobiusSeamSnap(board, bottom, top);
            expectMobiusSeamSnap(board, top, bottom);
        }
    });

    it('generates paired Voronoi mobius metadata without flipped seam dependencies', () => {
        const board = testSquareVoronoiBoard(30, {
            type: 'voronoi',
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            seed: 'mobius-seam-voronoi',
        });
        expect(board.mobiusPairs?.['0']).toBe(35);
        expect(board.mobiusPairs?.['35']).toBe(0);
        expect(findMobiusFlipNeighbor(board)).toBe(null);
        board.pieces.forEach((piece, index) => {
            piece.neighbors.forEach((neighbor) => {
                const reverse = board.pieces[neighbor.piece].neighbors.find(
                    (entry) => entry.piece === index,
                );
                expect(reverse).toBeTruthy();
            });
        });
    });

    it('lays out Voronoi mobius paired positions from either side', () => {
        const board = testSquareVoronoiBoard(30, {
            type: 'voronoi',
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            seed: 'mobius-seam-voronoi',
        });
        const paired = pairedPiece(board, 0);
        expect(paired).toBe(35);
        if (paired === null) return;
        const position = board.pieces[0].center;
        const layout = buildPuzzleLayout(board, {
            positions: {'0': position},
            connections: {},
        });

        expect(layout.positions.get(0)).toEqual(position);
        expect(layout.positions.get(paired)).toEqual(mobiusPairPosition(board, 0, position));
    });

    it('snaps paired-side mobius pieces to the canonical front-side connection', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const draggedPositions = new Map([[15, {x: 630, y: 630}]]);
        const allPositions = new Map([
            [15, {x: 630, y: 630}],
            [14, {x: 450, y: 630}],
        ]);

        expect(
            snapCandidates({
                board,
                layout: buildPuzzleLayout(board, {positions: {}, connections: {}}),
                draggedPieces: new Set([15]),
                draggedPositions,
                allPositions,
                snapThreshold: 2,
            }),
        ).toEqual([{from: 15, to: 14, key: connectionKey(0, 1), strength: 1}]);
    });

    it('snaps the exported mobius three-piece columns in their current outer positions', () => {
        const snapshot = readJigsawStateSnapshot('mobius.json');
        const {board, state} = snapshot;
        const positionVersions = snapshotPositionVersions(snapshot);
        const layout = buildPuzzleLayout(board, state, positionVersions ? {positionVersions} : {});
        const draggedPieces = new Set([0, 3, 6]);
        const allPositions = positionsForSnap({
            board,
            layout,
            localPositions: new Map(),
            space: 'outer',
            persistedPositions: state.positions,
            positionVersions,
        });
        const draggedPositions = new Map<number, Coord>();
        for (const piece of draggedPieces) {
            const position = allPositions.get(piece);
            expect(position).toBeTruthy();
            if (position) draggedPositions.set(piece, position);
        }

        const candidates = snapCandidates({
            board,
            layout,
            draggedPieces,
            draggedPositions,
            allPositions,
            snapThreshold: snapThreshold(board),
        });

        expect(candidates.map((candidate) => candidate.key)).toEqual(
            expect.arrayContaining([connectionKey(0, 1), connectionKey(3, 4), connectionKey(6, 7)]),
        );
    });

    it('snaps the exported mobius surface components in their current board positions', () => {
        const snapshot = readJigsawStateSnapshot('mobius2.json');
        const {board, state} = snapshot;
        const positionVersions = snapshotPositionVersions(snapshot);
        const layout = buildPuzzleLayout(board, state, positionVersions ? {positionVersions} : {});
        const surfacePositions = positionsForSnap({
            board,
            layout,
            localPositions: new Map(),
            space: 'surface',
            persistedPositions: state.positions,
            positionVersions,
        });
        const draggedPieces = new Set([0, 1, 3, 4, 6, 7, 10, 11, 13, 14, 16, 17]);
        const draggedPositions = new Map<number, Coord>();
        for (const piece of draggedPieces) {
            const position = surfacePositions.get(piece);
            expect(position).toBeTruthy();
            if (position) draggedPositions.set(piece, position);
        }

        const candidates = snapCandidates({
            board,
            layout,
            draggedPieces,
            draggedPositions,
            allPositions: surfacePositions,
            snapThreshold: snapThreshold(board),
            distanceBetween: (a, b) => mobiusDistance(a, b, surfaceSizeForBoard(board)),
        });

        expect(candidates.map((candidate) => candidate.key)).toEqual(
            expect.arrayContaining([connectionKey(1, 2), connectionKey(4, 5)]),
        );
    });

    it('snaps the exported mobius board component to the current lone board piece', () => {
        const snapshot = readJigsawStateSnapshot('mobius3.json');
        const {board, state} = snapshot;
        const positionVersions = snapshotPositionVersions(snapshot);
        const layout = buildPuzzleLayout(board, state, positionVersions ? {positionVersions} : {});
        const surfacePositions = positionsForSnap({
            board,
            layout,
            localPositions: new Map(),
            space: 'surface',
            persistedPositions: state.positions,
            positionVersions,
        });
        const draggedPieces = new Set([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 16, 17]);
        const draggedPositions = new Map<number, Coord>();
        for (const piece of draggedPieces) {
            const position = surfacePositions.get(piece);
            expect(position).toBeTruthy();
            if (position) draggedPositions.set(piece, position);
        }

        const candidates = snapCandidates({
            board,
            layout,
            draggedPieces,
            draggedPositions,
            allPositions: surfacePositions,
            snapThreshold: snapThreshold(board),
            distanceBetween: (a, b) => mobiusDistance(a, b, surfaceSizeForBoard(board)),
        });

        expect(candidates.map((candidate) => candidate.key)).toEqual(
            expect.arrayContaining([connectionKey(5, 8), connectionKey(7, 8)]),
        );
    });

    it('snaps the exported Voronoi mobius component to the current lone board piece', () => {
        const snapshot = readJigsawStateSnapshot('mob-vor-snap.json');
        const {board, state} = snapshot;
        const positionVersions = snapshotPositionVersions(snapshot);
        const layout = buildPuzzleLayout(board, state, positionVersions ? {positionVersions} : {});
        const draggedComponent = layout.components.find((component) => component.includes(14));
        expect(draggedComponent).toBeTruthy();
        if (!draggedComponent) return;
        const componentIndex = layout.components.indexOf(draggedComponent);
        const anchor = layout.anchors.get(componentIndex);
        expect(anchor).toBe(14);
        if (anchor === undefined) return;
        const initialProjection = projectJigsawBoard(board, state, {positionVersions});
        const renderedPositions = projectedPositions(initialProjection.render.all);
        const anchorPosition = renderedPositions.get(anchor);
        expect(anchorPosition).toBeTruthy();
        if (!anchorPosition) return;
        const pieceOffsets = new Map<number, Coord>();
        for (const piece of draggedComponent) {
            const position = renderedPositions.get(piece);
            if (position) {
                pieceOffsets.set(piece, {
                    x: position.x - anchorPosition.x,
                    y: position.y - anchorPosition.y,
                });
            }
        }
        const dragProjection = projectJigsawDrag({
            board,
            connections: layout.connections,
            component: draggedComponent,
            anchor,
            pointer: anchorPosition,
            pointerOffset: {x: 0, y: 0},
            pieceOffsets,
            space: 'outer',
        });
        const draggedPieces = dragProjection.draggedPieces;
        const draggedPositions = dragProjection.positions;
        const projection = projectJigsawBoard(board, state, {
            positionVersions,
            activePieces: draggedPieces,
            activePositions: draggedPositions,
            activeRenderSpace: 'outer',
        });

        const candidates = snapCandidates({
            board,
            layout: projection.layout,
            draggedPieces,
            draggedPositions,
            allPositions: projection.snap.outer,
            snapThreshold: snapThreshold(board),
            distanceBetween: snapDistanceForBoard(board, dragProjection.snapSpace),
        });

        expect(candidates.map((candidate) => candidate.key)).toEqual(
            expect.arrayContaining([
                canonicalMobiusConnectionKey(board, 4, 0),
                canonicalMobiusConnectionKey(board, 20, 0),
            ]),
        );
    });

    it('computes filtered torus render copies around edges and corners', () => {
        const board = testSquareVoronoiBoard(12);

        expect(
            torusPieceCopies({
                board,
                piece: 0,
                position: {x: 90, y: 90},
                pan: {x: 0, y: 0},
            }).map((copy) => copy.key),
        ).toEqual(['0:0']);

        expect(
            torusPieceCopies({
                board,
                piece: 0,
                position: {x: 90, y: 10},
                pan: {x: 0, y: 0},
            }).map((copy) => copy.key),
        ).toEqual(['0:0', `0:${board.imageSize.height}`]);

        expect(
            torusPieceCopies({
                board,
                piece: 0,
                position: {x: 10, y: 10},
                pan: {x: 0, y: 0},
            }).map((copy) => copy.key),
        ).toEqual([
            '0:0',
            `${board.imageSize.width}:0`,
            `0:${board.imageSize.height}`,
            `${board.imageSize.width}:${board.imageSize.height}`,
        ]);
    });

    it('classifies torus viewport drops and persists outside drops as outer positions', () => {
        const size = {width: 720, height: 540};
        const state: JigsawState = {
            positions: {'3': {x: 630, y: 90}},
            connections: {[connectionKey(3, 0)]: 1},
        };

        expect(isInsideTorusViewport({x: 0, y: 540}, size)).toBe(true);
        expect(isInsideTorusViewport({x: -1, y: 20}, size)).toBe(false);
        expect(positionPatch(state, 3, outerPosition({x: 760, y: -40}))).toEqual({
            op: 'replace',
            path: [
                {type: 'key', key: 'positions'},
                {type: 'key', key: '3'},
            ],
            value: {x: 760, y: -40, outer: true},
        });
        expect(positionPatch(state, 4, outerPosition({x: -80, y: 120}))).toEqual({
            op: 'add',
            path: [
                {type: 'key', key: 'positions'},
                {type: 'key', key: '4'},
            ],
            value: {x: -80, y: 120, outer: true},
        });
    });

    it('converts visual torus drop positions through sub-canvas pan before storing', () => {
        const size = {width: 720, height: 540};

        expect(torusLogicalDropPosition({x: 300, y: 160}, {x: 120, y: 40}, size)).toEqual({
            x: 180,
            y: 120,
        });
        expect(torusLogicalDropPosition({x: 40, y: 20}, {x: 120, y: 40}, size)).toEqual({
            x: 640,
            y: 520,
        });
    });

    it('can compare torus snap candidates with wrapped distance', () => {
        const board = testSquareVoronoiBoard(12, {surface: 'torus'});
        const state: JigsawState = {
            positions: {
                '3': {x: 630, y: 90},
                '0': {x: 90, y: 90},
            },
            connections: {},
        };
        const layout = buildPuzzleLayout(board, state);
        const draggedPositions = new Map([[3, {x: 630, y: 90}]]);
        const allPositions = new Map([
            [3, {x: 630, y: 90}],
            [0, {x: 90, y: 90}],
        ]);

        expect(
            snapCandidates({
                board,
                layout,
                draggedPieces: new Set([3]),
                draggedPositions,
                allPositions,
                snapThreshold: 2,
                distanceBetween: (a, b) => wrappedDistance(a, b, board.imageSize),
            }),
        ).toEqual([{from: 3, to: 0, key: connectionKey(3, 0), strength: 1}]);
    });

    it('snaps first-time torus drops after converting visual sub-canvas coordinates through pan', () => {
        const board = testSquareVoronoiBoard(12, {surface: 'torus'});
        const state: JigsawState = {
            positions: {
                '0': {x: 90, y: 90},
            },
            connections: {},
        };
        const layout = buildPuzzleLayout(board, state);
        const visualDrop = {x: 30, y: 130};
        const logicalDrop = torusLogicalDropPosition(visualDrop, {x: 120, y: 40}, board.imageSize);
        const draggedPositions = new Map([[3, logicalDrop]]);
        const allPositions = new Map([
            [0, {x: 90, y: 90}],
            [3, logicalDrop],
        ]);

        expect(logicalDrop).toEqual({x: 630, y: 90});
        expect(
            snapCandidates({
                board,
                layout,
                draggedPieces: new Set([3]),
                draggedPositions,
                allPositions,
                snapThreshold: 2,
                distanceBetween: (a, b) => wrappedDistance(a, b, board.imageSize),
            }),
        ).toEqual([{from: 3, to: 0, key: connectionKey(3, 0), strength: 1}]);
    });

    it('computes stronger snap edges when the dragged endpoint is shallower than the dragged anchor', () => {
        expect(snapStrength({draggedMaxDepth: 5, draggedEndpointDepth: 2})).toBe(4);
    });

    it('arranges unplaced pieces deterministically around the stage border', () => {
        const board = testSquareVoronoiBoard(12);
        expect(arrangeUnplacedPieces(board, [0, 1, 2], {width: 720, height: 540}, 123)).toEqual(
            arrangeUnplacedPieces(board, [0, 1, 2], {width: 720, height: 540}, 123),
        );
    });

    it('uses the preferred sub-board placement when it is empty', () => {
        const board = testSquareVoronoiBoard(12);
        const preferred = {x: 100, y: 120};

        expect(
            findNonOverlappingComponentPlacement({
                board,
                movingPieces: [0],
                authorityPiece: 0,
                pieceOffsets: new Map([[0, {x: 0, y: 0}]]),
                occupiedPositions: new Map(),
                preferredPosition: preferred,
            }),
        ).toEqual(preferred);
    });

    it('moves to a nearby sub-board placement when the preferred position collides', () => {
        const board = testSquareVoronoiBoard(12);
        const preferred = {x: 100, y: 120};
        const occupiedPositions = new Map([[1, preferred]]);

        const placement = findNonOverlappingComponentPlacement({
            board,
            movingPieces: [0],
            authorityPiece: 0,
            pieceOffsets: new Map([[0, {x: 0, y: 0}]]),
            occupiedPositions,
            preferredPosition: preferred,
        });

        expect(placement).toBeTruthy();
        expect(placement).not.toEqual(preferred);
        expect(
            rectsOverlap(rectForPiece(board, 0, placement!), rectForPiece(board, 1, preferred)),
        ).toBe(false);
    });

    it('avoids multiple occupied sub-board placements', () => {
        const board = testSquareVoronoiBoard(12);
        const preferred = {x: 100, y: 120};
        const occupiedPositions = new Map([
            [1, preferred],
            [2, {x: 298, y: 120}],
            [3, {x: -98, y: 120}],
        ]);

        const placement = findNonOverlappingComponentPlacement({
            board,
            movingPieces: [0],
            authorityPiece: 0,
            pieceOffsets: new Map([[0, {x: 0, y: 0}]]),
            occupiedPositions,
            preferredPosition: preferred,
        });

        expect(placement).toBeTruthy();
        for (const [piece, position] of occupiedPositions) {
            expect(
                rectsOverlap(
                    rectForPiece(board, 0, placement!),
                    rectForPiece(board, piece, position),
                ),
            ).toBe(false);
        }
    });

    it('checks a connected component as one moving sub-board placement', () => {
        const board = testSquareVoronoiBoard(12);
        const preferred = {x: 100, y: 120};
        const occupiedPositions = new Map([[5, {x: 280, y: 120}]]);

        const placement = findNonOverlappingComponentPlacement({
            board,
            movingPieces: [0, 1],
            authorityPiece: 0,
            pieceOffsets: new Map([
                [0, {x: 0, y: 0}],
                [1, {x: 180, y: 0}],
            ]),
            occupiedPositions,
            preferredPosition: preferred,
        });

        expect(placement).toBeTruthy();
        expect(placement).not.toEqual(preferred);
        const occupiedRect = rectForPiece(board, 5, occupiedPositions.get(5)!);
        expect(rectsOverlap(rectForPiece(board, 0, placement!), occupiedRect)).toBe(false);
        expect(
            rectsOverlap(
                rectForPiece(board, 1, {x: placement!.x + 180, y: placement!.y}),
                occupiedRect,
            ),
        ).toBe(false);
    });

    it('detects rectangle overlap and edge-touching correctly', () => {
        expect(
            rectsOverlap(
                {left: 0, top: 0, right: 10, bottom: 10},
                {left: 9, top: 9, right: 20, bottom: 20},
            ),
        ).toBe(true);
        expect(
            overlapArea(
                {left: 0, top: 0, right: 10, bottom: 10},
                {left: 9, top: 9, right: 20, bottom: 20},
            ),
        ).toBe(1);
        expect(
            rectsOverlap(
                {left: 0, top: 0, right: 10, bottom: 10},
                {left: 10, top: 0, right: 20, bottom: 10},
            ),
        ).toBe(false);
    });

    it('reflects asymmetric piece bounds when rendering mirrored mobius copies', () => {
        const board = testSquareVoronoiBoard(30, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            tabs: true,
            seed: 'mirrored-bounds',
        });
        const piece = board.pieces.findIndex(
            ({bounds}) => Math.abs(bounds.left * 2 + bounds.width) > 1,
        );
        expect(piece).toBeGreaterThanOrEqual(0);
        const position = {x: 300, y: 180};
        const normal = rectForPiece(board, piece, position);
        const mirrored = rectForPiece(board, piece, position, 0, {x: true, y: false});

        expect(normal.left - position.x).toBeCloseTo(board.pieces[piece].bounds.left);
        expect(mirrored.right - position.x).toBeCloseTo(-board.pieces[piece].bounds.left);
        expect(normal.right - position.x).toBeCloseTo(-mirrored.left + position.x);
        expect(mirrored.top).toBeCloseTo(normal.top);
        expect(mirrored.bottom).toBeCloseTo(normal.bottom);
    });

    it('uses the half-height mobius display period when a vertical pan wraps upward', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const surfaceSize = surfaceSizeForBoard(board);
        const [copy] = mobiusPieceCopiesForRender({
            board,
            piece: 0,
            position: {x: 90, y: 90},
            panY: surfaceSize.height * 2 - 20,
            surfaceSize,
        });

        expect(copy).toMatchObject({
            position: {x: 90, y: 70},
            period: 2,
            back: false,
            primary: true,
        });
    });

    it('reports back-side mobius copies as the odd half-height period', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        });
        const surfaceSize = surfaceSizeForBoard(board);
        const [copy] = mobiusPieceCopiesForRender({
            board,
            piece: 15,
            position: {x: 630, y: surfaceSize.height + 60},
            panY: 0,
            surfaceSize,
        });

        expect(copy).toMatchObject({
            position: {x: 630, y: surfaceSize.height + 60},
            period: 1,
            back: true,
            primary: true,
        });
    });

    it('uses the half-width mobius display period when a horizontal pan wraps leftward', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'horizontal',
        });
        const surfaceSize = surfaceSizeForBoard(board);
        const [copy] = mobiusPieceCopiesForRender({
            board,
            piece: 0,
            position: {x: 90, y: 90},
            panX: surfaceSize.width * 2 - 20,
            surfaceSize,
        });

        expect(copy).toMatchObject({
            position: {x: 70, y: 90},
            period: 2,
            back: false,
            primary: true,
        });
    });

    it('reports horizontal back-side mobius copies as the odd half-width period', () => {
        const board = testSquareVoronoiBoard(12, {
            surface: 'mobius',
            mobiusOrientation: 'horizontal',
        });
        const surfaceSize = surfaceSizeForBoard(board);
        const [copy] = mobiusPieceCopiesForRender({
            board,
            piece: 20,
            position: {x: surfaceSize.width + 60, y: 450},
            panX: 0,
            surfaceSize,
        });

        expect(copy).toMatchObject({
            position: {x: surfaceSize.width + 60, y: 450},
            period: 1,
            back: true,
            primary: true,
        });
    });

    it('measures polygon overlap area and treats edge touching as zero overlap', () => {
        const square = [
            {x: 0, y: 0},
            {x: 10, y: 0},
            {x: 10, y: 10},
            {x: 0, y: 10},
        ];
        const overlapping = [
            {x: 5, y: 5},
            {x: 15, y: 5},
            {x: 15, y: 15},
            {x: 5, y: 15},
        ];
        const touching = [
            {x: 10, y: 0},
            {x: 20, y: 0},
            {x: 20, y: 10},
            {x: 10, y: 10},
        ];

        expect(packingPolygonArea(square)).toBe(100);
        expect(polygonOverlapArea(square, overlapping)).toBeCloseTo(25);
        expect(polygonOverlapArea(square, touching)).toBe(0);
    });

    it('uses the smaller piece as the polygon overlap ratio denominator', () => {
        const small = [
            {x: 0, y: 0},
            {x: 10, y: 0},
            {x: 10, y: 10},
            {x: 0, y: 10},
        ];
        const large = [
            {x: 5, y: 5},
            {x: 25, y: 5},
            {x: 25, y: 25},
            {x: 5, y: 25},
        ];

        expect(polygonOverlapRatio(small, large)).toBeCloseTo(0.25);
    });

    it('checks whether placed pieces remain outside the image rectangle', () => {
        const board = testSquareVoronoiBoard(12);
        expect(isPlacedPieceOutsideStage(board, 0, {x: 90, y: -90}, board.imageSize)).toBe(true);
        expect(isPlacedPieceOutsideStage(board, 0, {x: 90, y: -89}, board.imageSize)).toBe(false);
        expect(
            pieceBorderDistanceFromStage(board, 0, {x: 90, y: -100}, board.imageSize),
        ).toBeCloseTo(10);
    });

    it('converts tabbed masks to collision polygons using only segment endpoints', () => {
        const board = testSquareVoronoiBoard(30, {tabs: true, seed: 'packing-endpoints'});
        const pieceIndex = board.pieces.findIndex((piece) =>
            piece.mask.some((segment) => segment.type === 'Cubic'),
        );
        expect(pieceIndex).toBeGreaterThanOrEqual(0);
        const piece = board.pieces[pieceIndex];

        expect(endpointPolygonForPiece(board, pieceIndex)).toEqual(
            piece.mask.map((segment) => segment.to),
        );
    });

    it('summarizes packing metrics for placed pieces', () => {
        const board = testSquareVoronoiBoard(12);
        const positions = new Map([
            [0, {x: 90, y: -90}],
            [1, {x: 270, y: -90}],
        ]);

        expect(packingMetricsForPositions(board, positions, board.imageSize)).toMatchObject({
            placedCount: 2,
            maxBorderDistance: 0,
            overlapViolations: 0,
            outsideViolations: 0,
        });
        expect(placedPieceOverlapRatio(board, 0, positions.get(0)!, 1, positions.get(1)!)).toBe(0);
    });

    it('uses grid packing for small boards and perimeter shelves for 120 pieces and above', () => {
        const smallBoard = testSquareVoronoiBoard(60);
        const smallPieces = smallBoard.pieces.map((_piece, index) => index);
        expect(arrangeUnplacedPieces(smallBoard, smallPieces, smallBoard.imageSize, 42)).toEqual(
            arrangeUnplacedPiecesBestFirstGrid(smallBoard, smallPieces, smallBoard.imageSize, 42),
        );

        const largeBoard = testSquareVoronoiBoard(120);
        const largePieces = largeBoard.pieces.map((_piece, index) => index);
        expect(arrangeUnplacedPieces(largeBoard, largePieces, largeBoard.imageSize, 42)).toEqual(
            arrangeUnplacedPiecesPerimeterShelves(
                largeBoard,
                largePieces,
                largeBoard.imageSize,
                42,
            ),
        );
    });

    it('computes the shuffle preview margin from the shortest stage side', () => {
        expect(shufflePreviewMarginForStage({width: 720, height: 540})).toBe(54);
        expect(shufflePreviewMarginForStage({width: 0, height: 540})).toBe(0);
        expect(shufflePreviewMarginForStage({width: 720, height: 0})).toBe(0);
        expect(shufflePreviewMarginForStage({width: Number.NaN, height: 540})).toBe(0);
    });

    it('keeps grid-packed shuffled pieces away from the preview rectangle', () => {
        const board = testSquareVoronoiBoard(12);
        const pieces = board.pieces.map((_piece, index) => index);
        const stage = board.imageSize;
        const margin = shufflePreviewMarginForStage(stage);
        const positions = arrangeUnplacedPieces(board, pieces, stage, 42, margin);
        const repeated = arrangeUnplacedPieces(board, pieces, stage, 42, margin);
        const expandedStage = {width: stage.width + margin * 2, height: stage.height + margin * 2};
        const metrics = packingMetricsForPositions(board, positions, stage);

        expect(positions).toEqual(repeated);
        expect(positions.size).toBe(pieces.length);
        expect(metrics.outsideViolations).toBe(0);
        expect(metrics.overlapViolations).toBe(0);
        for (const [piece, position] of positions) {
            expect(
                pieceBorderDistanceFromStage(board, piece, position, stage),
            ).toBeGreaterThanOrEqual(margin - 1e-6);
            expect(
                isPlacedPieceOutsideStage(
                    board,
                    piece,
                    {x: position.x + margin, y: position.y + margin},
                    expandedStage,
                ),
            ).toBe(true);
        }
    });

    it('keeps perimeter-shelf shuffled pieces away from the preview rectangle', () => {
        const board = testSquareVoronoiBoard(120);
        const pieces = board.pieces.map((_piece, index) => index);
        const stage = board.imageSize;
        const margin = shufflePreviewMarginForStage(stage);
        const positions = arrangeUnplacedPieces(board, pieces, stage, 42, margin);
        const expandedStage = {width: stage.width + margin * 2, height: stage.height + margin * 2};
        const metrics = packingMetricsForPositions(board, positions, stage);

        expect(positions.size).toBe(pieces.length);
        expect(metrics.outsideViolations).toBe(0);
        expect(metrics.overlapViolations).toBe(0);
        for (const [piece, position] of positions) {
            expect(
                pieceBorderDistanceFromStage(board, piece, position, stage),
            ).toBeGreaterThanOrEqual(margin - 1e-6);
            expect(
                isPlacedPieceOutsideStage(
                    board,
                    piece,
                    {x: position.x + margin, y: position.y + margin},
                    expandedStage,
                ),
            ).toBe(true);
        }
    });

    it.each([12, 30, 60, 120])(
        'arranges all %s square Voronoi pieces within packing constraints',
        (pieceCount) => {
            const board = testSquareVoronoiBoard(pieceCount);
            const pieces = board.pieces.map((_piece, index) => index);
            const positions = arrangeUnplacedPieces(board, pieces, board.imageSize, 42);
            const metrics = packingMetricsForPositions(board, positions, board.imageSize);

            expect(positions.size).toBe(pieceCount);
            expect(metrics.outsideViolations).toBe(0);
            expect(metrics.overlapViolations).toBe(0);
            expect(metrics.maxOverlapRatio).toBeLessThanOrEqual(0.1);
        },
    );

    it('packs shuffled pieces outside the board with bounded border distance', () => {
        const board = testSquareVoronoiBoard(12);
        const positions = arrangeUnplacedPieces(
            board,
            board.pieces.map((_piece, index) => index),
            board.imageSize,
            0,
        );
        const metrics = packingMetricsForPositions(board, positions, board.imageSize);

        expect(metrics.outsideViolations).toBe(0);
        expect(metrics.overlapViolations).toBe(0);
        expect(metrics.maxBorderDistance).toBeLessThan(estimatedPieceSize(board).height * 1.25);
    });

    it('arranges Voronoi pieces within packing constraints', () => {
        const board = testSquareVoronoiBoard(30, {type: 'voronoi'});
        const pieces = board.pieces.map((_piece, index) => index);
        const positions = arrangeUnplacedPieces(board, pieces, board.imageSize, 42);
        const metrics = packingMetricsForPositions(board, positions, board.imageSize);

        expect(positions.size).toBe(30);
        expect(metrics.outsideViolations).toBe(0);
        expect(metrics.overlapViolations).toBe(0);
        expect(metrics.maxOverlapRatio).toBeLessThanOrEqual(0.1);
    });

    it.each([
        ['square Voronoi', testSquareVoronoiBoard(30, {tabs: true})],
        [
            'jittered Voronoi',
            testSquareVoronoiBoard(30, {type: 'voronoi', jitterRatio: 0.18, tabs: true}),
        ],
    ])('arranges tabbed %s pieces within packing constraints', (_name, board) => {
        const pieces = board.pieces.map((_piece, index) => index);
        const positions = arrangeUnplacedPieces(board, pieces, board.imageSize, 42);
        const metrics = packingMetricsForPositions(board, positions, board.imageSize);

        expect(positions.size).toBe(30);
        expect(metrics.outsideViolations).toBe(0);
        expect(metrics.overlapViolations).toBe(0);
        expect(metrics.maxOverlapRatio).toBeLessThanOrEqual(0.1);
    });

    it.each([
        [600, false],
        [1000, false],
        [1000, true],
    ] satisfies Array<[number, boolean]>)(
        'packs %s-piece square Voronoi boards outside the image rectangle',
        (pieceCount, tabs) => {
            const board = testSquareVoronoiBoard(pieceCount, {
                tabs,
                seed: `packing-${pieceCount}-${tabs}`,
            });
            const pieces = board.pieces.map((_piece, index) => index);
            const positions = arrangeUnplacedPieces(board, pieces, board.imageSize, 42);
            const metrics = packingMetricsForPositions(board, positions, board.imageSize);

            expect(positions.size).toBe(pieceCount);
            expect(metrics.outsideViolations).toBe(0);
            expect(metrics.overlapViolations).toBe(0);
            expect(metrics.maxOverlapRatio).toBeLessThanOrEqual(0.1);
            expect(metrics.maxBorderDistance).toBeLessThan(board.imageSize.width * 1.1);
        },
    );

    it('returns no unplaced positions for empty input or invalid stages', () => {
        const board = testSquareVoronoiBoard(12);
        expect(arrangeUnplacedPieces(board, [], board.imageSize, 1).size).toBe(0);
        expect(arrangeUnplacedPieces(board, [0, 1], {width: 0, height: 540}, 1).size).toBe(0);
        expect(arrangeUnplacedPieces(board, [0, 1], {width: 720, height: 0}, 1).size).toBe(0);
    });
});

function expectMobiusSeamRelation(
    board: ReturnType<typeof generateJigsawBoard>,
    from: number,
    to: number,
) {
    const relation = board.pieces[from]?.neighbors.find((neighbor) => neighbor.piece === to);
    const reverse = board.pieces[to]?.neighbors.find((neighbor) => neighbor.piece === from);

    expect(relation).toBeTruthy();
    expect(relation?.flip).toEqual({x: true, y: false});
    expect(reverse).toBeTruthy();
    expect(reverse?.flip).toEqual({x: true, y: false});
    const expectedReverse = reverseOffsetForFlip(relation?.offset ?? {x: 0, y: 0}, relation?.flip);
    expect(reverse?.offset.x).toBeCloseTo(expectedReverse.x);
    expect(reverse?.offset.y).toBeCloseTo(expectedReverse.y);
}

function expectMobiusLoopRelation(
    board: ReturnType<typeof generateJigsawBoard>,
    from: number,
    to: number,
) {
    const relation = board.pieces[from]?.neighbors.find((neighbor) => neighbor.piece === to);
    const reverse = board.pieces[to]?.neighbors.find((neighbor) => neighbor.piece === from);

    expect(relation).toBeTruthy();
    expect(relation?.flip).toBeUndefined();
    expect(reverse).toBeTruthy();
    expect(reverse?.flip).toBeUndefined();
    expect(reverse?.offset.x).toBeCloseTo(-(relation?.offset.x ?? 0));
    expect(reverse?.offset.y).toBeCloseTo(-(relation?.offset.y ?? 0));
}

function expectMobiusSeamSnap(
    board: ReturnType<typeof generateJigsawBoard>,
    from: number,
    to: number,
) {
    const size = surfaceSizeForBoard(board);
    const relation = board.pieces[from]?.neighbors.find((neighbor) => neighbor.piece === to);
    expect(relation).toBeTruthy();
    if (!relation) return;
    const fromPosition = board.pieces[from].center;
    const toPosition = {
        x: fromPosition.x + relation.offset.x,
        y: fromPosition.y + relation.offset.y,
    };
    const layout = buildPuzzleLayout(board, {
        positions: {
            [String(from)]: fromPosition,
            [String(to)]: toPosition,
        },
        connections: {},
    });

    expect(
        snapCandidates({
            board,
            layout,
            draggedPieces: new Set([from]),
            draggedPositions: new Map([[from, fromPosition]]),
            allPositions: new Map([
                [from, fromPosition],
                [to, toPosition],
            ]),
            snapThreshold: 2,
            distanceBetween: (a, b) => mobiusDistance(a, b, size),
        }),
    ).toEqual([{from, to, key: canonicalMobiusConnectionKey(board, from, to), strength: 1}]);
}

function readJigsawStateSnapshot(name: string): JigsawStateSnapshot {
    return JSON.parse(
        readFileSync(new URL(`./testdata/${name}`, import.meta.url), 'utf8'),
    ) as JigsawStateSnapshot;
}

function snapshotPositionVersions(snapshot: JigsawStateSnapshot) {
    if (!snapshot.positionVersions) return undefined;
    const versions = new Map<number, string>();
    for (const [key, version] of Object.entries(snapshot.positionVersions)) {
        const piece = Number(key);
        if (Number.isInteger(piece)) versions.set(piece, version);
    }
    return versions;
}

function findMobiusFlipNeighbor(board: ReturnType<typeof generateJigsawBoard>) {
    for (let from = 0; from < board.pieces.length; from++) {
        const relation = board.pieces[from].neighbors.find((neighbor) => neighbor.flip?.x === true);
        if (relation) return {from, to: relation.piece};
    }
    return null;
}

function reverseOffsetForFlip(
    offset: {x: number; y: number},
    flip: {x: boolean; y: boolean} | undefined,
) {
    return {
        x: flip?.x ? offset.x : -offset.x,
        y: flip?.y ? offset.y : -offset.y,
    };
}

function maskFitsBounds(piece: {
    bounds: {left: number; top: number; width: number; height: number};
    mask: Array<{to: {x: number; y: number}}>;
}) {
    const right = piece.bounds.left + piece.bounds.width;
    const bottom = piece.bounds.top + piece.bounds.height;
    return piece.mask.every(
        (segment) =>
            segment.to.x >= piece.bounds.left - 1e-6 &&
            segment.to.x <= right + 1e-6 &&
            segment.to.y >= piece.bounds.top - 1e-6 &&
            segment.to.y <= bottom + 1e-6,
    );
}

function hasCurvedSegment(mask: Array<{type: string}>) {
    return mask.some((segment) => segment.type === 'Cubic' || segment.type === 'Quadratic');
}

function maxCurveExcursion(board: ReturnType<typeof generateJigsawBoard>) {
    let max = 0;
    for (const piece of board.pieces) {
        for (const segment of piece.mask) {
            if (segment.type === 'Cubic') {
                max = Math.max(
                    max,
                    distance(segment.control1, segment.to),
                    distance(segment.control2, segment.to),
                );
            } else if (segment.type === 'Quadratic') {
                max = Math.max(max, distance(segment.control, segment.to));
            }
        }
    }
    return max;
}

function expectFinitePieceGeometry(piece: {
    center: {x: number; y: number};
    bounds: {left: number; top: number; width: number; height: number};
    mask: Array<{to: {x: number; y: number}}>;
}) {
    expect(Number.isFinite(piece.center.x)).toBe(true);
    expect(Number.isFinite(piece.center.y)).toBe(true);
    expect(Number.isFinite(piece.bounds.left)).toBe(true);
    expect(Number.isFinite(piece.bounds.top)).toBe(true);
    expect(piece.bounds.width).toBeGreaterThan(0);
    expect(piece.bounds.height).toBeGreaterThan(0);
    expect(piece.mask.length).toBeGreaterThanOrEqual(3);
}

function distance(a: {x: number; y: number}, b: {x: number; y: number}) {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

function totalMaskArea(board: ReturnType<typeof generateJigsawBoard>) {
    return board.pieces.reduce(
        (sum, piece) => sum + polygonArea(piece.mask.map((segment) => segment.to)),
        0,
    );
}

function polygonArea(points: Array<{x: number; y: number}>) {
    let area = 0;
    for (let index = 0; index < points.length; index++) {
        const current = points[index];
        const next = points[(index + 1) % points.length];
        area += current.x * next.y - next.x * current.y;
    }
    return Math.abs(area) / 2;
}
