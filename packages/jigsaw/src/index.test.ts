import {describe, expect, it} from 'vitest';
import {
    componentOuterBorderPaths,
    generateJigsawBoard,
    isJigsawSurface,
    jigsawBoardTabCircles,
    jigsawBoardToSvg,
    svgPathForMask,
    type JigsawMonotileBoardOptions,
    type JigsawPiece,
    type JigsawVoronoiBoardOptions,
    type PathSegment,
} from './index';

function squareVoronoiOptions(
    overrides: Partial<JigsawVoronoiBoardOptions> = {},
): JigsawVoronoiBoardOptions {
    const surface = overrides.surface ?? 'plane';
    const imageSize = overrides.imageSize ?? {width: 720, height: 540};
    const shapesAcross = overrides.shapesAcross ?? 4;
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

function hexVoronoiOptions(overrides: Partial<JigsawVoronoiBoardOptions> = {}): JigsawVoronoiBoardOptions {
    return squareVoronoiOptions({fundamentalShape: 'hex', shapesAcross: 6, ...overrides});
}

function triangleVoronoiOptions(overrides: Partial<JigsawVoronoiBoardOptions> = {}): JigsawVoronoiBoardOptions {
    return squareVoronoiOptions({fundamentalShape: 'triangle', shapesAcross: 6, ...overrides});
}

function monotileOptions(overrides: Partial<JigsawMonotileBoardOptions> = {}): JigsawMonotileBoardOptions {
    return {
        type: 'monotile',
        imageSize: {width: 720, height: 540},
        shapesAcross: 6,
        monotileOrigin: {x: 0.5, y: 0.5},
        clipToBoard: true,
        tabs: false,
        dropAreaRatio: 0,
        suppressTabsBelowEdgeLengthRatio: 0.08,
        seed: 'jigsaw',
        margin: {width: 0, color: '#000000'},
        ...overrides,
        tabOffset: overrides.tabOffset ?? 0,
    };
}

describe('jigsaw board generation', () => {
    it('keeps legacy missing and explicit zero tab offsets centered', () => {
        const options = squareVoronoiOptions({tabs: true, seed: 'centered-tabs'});
        const {tabOffset: _tabOffset, ...legacyOptions} = options;

        expect(generateJigsawBoard(legacyOptions as JigsawVoronoiBoardOptions)).toEqual(
            generateJigsawBoard({...options, tabOffset: 0}),
        );
    });

    it('uses seeded deterministic nonzero tab offsets', () => {
        const options = squareVoronoiOptions({tabs: true, tabOffset: 1, seed: 'offset-tabs'});
        const centered = generateJigsawBoard({...options, tabOffset: 0});
        const first = generateJigsawBoard(options);
        const second = generateJigsawBoard(options);

        expect(first).toEqual(second);
        expect(first.pieces.map((piece) => piece.mask)).not.toEqual(centered.pieces.map((piece) => piece.mask));
    });

    it('shrinks low-jitter tabs in proportion to tab offset', () => {
        const options = squareVoronoiOptions({jitterRatio: 0.1, tabs: true, seed: 'tab-size'});
        const centered = tabRadiiByEdge(generateJigsawBoard({...options, tabOffset: 0}));
        const halfOffset = tabRadiiByEdge(generateJigsawBoard({...options, tabOffset: 0.5}));
        const fullOffset = tabRadiiByEdge(generateJigsawBoard({...options, tabOffset: 1}));
        const threshold = squareVoronoiOptions({jitterRatio: 0.2, tabs: true, seed: 'tab-size-threshold'});
        const thresholdCentered = tabRadiiByEdge(generateJigsawBoard({...threshold, tabOffset: 0}));
        const thresholdOffset = tabRadiiByEdge(generateJigsawBoard({...threshold, tabOffset: 1}));

        expectTabRadiusScale(centered, halfOffset, 0.925);
        expectTabRadiusScale(centered, fullOffset, 0.85);
        expectTabRadiusScale(thresholdCentered, thresholdOffset, 1);
    });

    it('keeps offset tabs clear of edge endpoints and other tabs', () => {
        const board = generateJigsawBoard(
            squareVoronoiOptions({tabs: true, tabOffset: 1, seed: 'offset-clearance'}),
        );
        const tabs = jigsawBoardTabCircles(board);
        const margin = Math.min(board.imageSize.width / board.grid.cols, board.imageSize.height / board.grid.rows) / 10;

        expect(tabs.length).toBeGreaterThan(0);
        for (const tab of tabs) {
            expect(distancePoints(tab.center, tab.edgeStart)).toBeGreaterThanOrEqual(tab.radius - 1e-6);
            expect(distancePoints(tab.center, tab.edgeEnd)).toBeGreaterThanOrEqual(tab.radius - 1e-6);
        }
        for (let first = 0; first < tabs.length; first++) {
            for (let second = first + 1; second < tabs.length; second++) {
                expect(distancePoints(tabs[first].center, tabs[second].center)).toBeGreaterThanOrEqual(
                    tabs[first].radius + tabs[second].radius + margin - 1e-6,
                );
            }
        }
    });

    it('defaults missing shapes down to shapes across', () => {
        const {shapesDown: _shapesDown, ...options} = squareVoronoiOptions();
        const board = generateJigsawBoard(options);

        expect(board.pieceCount).toBe(16);
        expect(board.pieces[0].bounds).toEqual({
            left: -90,
            top: -67.5,
            width: 180,
            height: 135,
        });
    });

    it('generates a rectangular Voronoi grid with explicit axis densities', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({shapesAcross: 5, shapesDown: 3}));

        expect(board.pieceCount).toBe(15);
        expect(board.pieces[0].bounds).toEqual({
            left: -72,
            top: -90,
            width: 144,
            height: 180,
        });
    });

    it('generates a zero-jitter square Voronoi board', () => {
        const board = generateJigsawBoard(squareVoronoiOptions());
        expect(board.pieceCount).toBe(12);
        expect(board.grid).toEqual({cols: 4, rows: 3});
        expect(board.pieces).toHaveLength(12);
        board.pieces.forEach((piece) => {
            expect(piece.bounds).toEqual({
                left: -90,
                top: -90,
                width: 180,
                height: 180,
            });
        });
    });

    it('generates square Voronoi cells for custom image dimensions', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({
            imageSize: {width: 700, height: 200},
            shapesAcross: 7,
        }));
        expect(board.pieceCount).toBe(14);
        expect(board.grid).toEqual({cols: 5, rows: 3});
        expect(board.pieces).toHaveLength(14);
        expect(board.pieces[0].bounds).toEqual({
            left: -50,
            top: -50,
            width: 100,
            height: 100,
        });
    });

    it('accepts explicit plane boards and validates surface names', () => {
        const board = generateJigsawBoard(squareVoronoiOptions());
        expect(isJigsawSurface('plane')).toBe(true);
        expect(isJigsawSurface('torus')).toBe(true);
        expect(isJigsawSurface('mobius')).toBe(true);
        expect(isJigsawSurface('sphere')).toBe(false);
        expect(board.surface).toBeUndefined();
    });

    it('generates square Voronoi torus boards with wrapped neighbors and shortest offsets', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({surface: 'torus'}));
        expect(board.surface).toBe('torus');
        expect(board.pieces.every((piece) => piece.neighbors.length === 4)).toBe(true);

        const rightToLeft = board.pieces[3].neighbors.find((neighbor) => neighbor.piece === 0);
        const leftToRight = board.pieces[0].neighbors.find((neighbor) => neighbor.piece === 3);
        expect(rightToLeft?.offset).toEqual({x: 180, y: 0});
        expect(leftToRight?.offset).toEqual({x: -180, y: -0});

        const bottomToTop = board.pieces[8].neighbors.find((neighbor) => neighbor.piece === 0);
        const topToBottom = board.pieces[0].neighbors.find((neighbor) => neighbor.piece === 8);
        expect(bottomToTop?.offset).toEqual({x: 0, y: 180});
        expect(topToBottom?.offset).toEqual({x: -0, y: -180});
    });

    it('generates square Voronoi mobius boards with full-image paired pieces', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            jitterRatio: 0.18,
            seed: 'vertical-mobius',
        }));
        expect(board.surface).toBe('mobius');
        expect(board.mobiusOrientation).toBe('vertical');
        expect(board.surfaceSize).toEqual({width: 720, height: 540});
        expect(board.imageSize).toEqual({width: 720, height: 1080});
        expect(board.pieceCount).toBe(24);
        expect(board.pieces).toHaveLength(24);
        expect(board.grid).toEqual({cols: 6, rows: 4});
        expect(Object.keys(board.mobiusPairs ?? {})).toHaveLength(24);

        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('generates horizontal square Voronoi mobius boards', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({
            surface: 'mobius',
            mobiusOrientation: 'horizontal',
            jitterRatio: 0.18,
            seed: 'horizontal-mobius',
        }));
        expect(board.surface).toBe('mobius');
        expect(board.mobiusOrientation).toBe('horizontal');
        expect(board.surfaceSize).toEqual({width: 720, height: 540});
        expect(board.imageSize).toEqual({width: 1440, height: 540});
        expect(board.pieceCount).toBe(24);
        expect(Object.keys(board.mobiusPairs ?? {})).toHaveLength(24);

        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('maps task-example mobius pairs and loop neighbors', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            imageSize: {width: 200, height: 200},
            shapesAcross: 2,
        }));
        expect(board.pieces).toHaveLength(8);
        expect(board.grid).toEqual({cols: 4, rows: 2});
        expect(Object.keys(board.mobiusPairs ?? {})).toHaveLength(8);
        expectMirroredMobiusPairMasks(board);
    });

    it('generates tabbed square Voronoi mobius geometry with paired pieces', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            jitterRatio: 0.18,
            tabs: true,
            seed: 'mobius-tabs',
        }));
        expect(board.pieces.some((piece) => hasCurvedSegment(piece.mask))).toBe(true);
        expectMirroredMobiusPairMasks(board);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('generates tabbed square Voronoi board geometry', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({shapesAcross: 6, tabs: true, seed: 'tabs'}));
        expect(board.pieces).toHaveLength(30);
        expect(board.pieces.some((piece) => hasCurvedSegment(piece.mask))).toBe(true);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('keeps square Voronoi tab radius constrained by nearby non-collinear edges', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({tabs: true, seed: 'tabs'}));
        expect(maxTabProtrusionBeyondCell(board, 180)).toBeLessThan(50);
    });

    it('keeps acute triangle Voronoi tabs from self-intersecting', () => {
        const board = generateJigsawBoard(triangleVoronoiOptions({
            imageSize: {width: 720, height: 540},
            shapesAcross: 8,
            jitterRatio: 0.9,
            tabs: true,
            seed: 14,
        }));

        expect(hasCurvedSegment(board.pieces[12].mask)).toBe(true);
        expect(sampledPieceSelfIntersection(board.pieces[12], 32), 'piece 12 should not self-intersect').toBeNull();
    });

    it('keeps sampled tabbed board outlines from self-intersecting', () => {
        const boards = [
            generateJigsawBoard(squareVoronoiOptions({shapesAcross: 6, tabs: true, tabOffset: 1, seed: 'tabs'})),
            generateJigsawBoard(hexVoronoiOptions({tabs: true, tabOffset: 1, seed: 'hex-tabs'})),
            generateJigsawBoard(triangleVoronoiOptions({shapesAcross: 8, jitterRatio: 0.9, tabs: true, tabOffset: 1, seed: 14})),
            generateJigsawBoard(monotileOptions({tabs: true, tabOffset: 1, seed: 'monotile-tabs'})),
            generateJigsawBoard(squareVoronoiOptions({surface: 'torus', tabs: true, tabOffset: 1, seed: 'torus-tabs'})),
            generateJigsawBoard(squareVoronoiOptions({
                surface: 'mobius',
                mobiusOrientation: 'vertical',
                jitterRatio: 0.18,
                tabs: true,
                tabOffset: 1,
                seed: 'mobius-tabs',
            })),
            generateJigsawBoard(squareVoronoiOptions({
                surface: 'mobius',
                mobiusOrientation: 'horizontal',
                jitterRatio: 0.18,
                tabs: true,
                tabOffset: 1,
                seed: 'horizontal-mobius-tabs',
            })),
        ];

        boards.forEach((board, boardIndex) => {
            board.pieces.forEach((piece, pieceIndex) => {
                const intersection = sampledPieceSelfIntersection(piece, 24);
                expect(
                    intersection,
                    `board ${boardIndex} piece ${pieceIndex} sampled self-intersection ${intersectionMessage(
                        intersection,
                    )}`,
                ).toBeNull();
            });
        });
    });

    it('generates full monotile geometry around the image bounds', () => {
        const board = generateJigsawBoard(monotileOptions({clipToBoard: false, seed: 'monotile'}));
        expect(board.backgroundColor).toBe('#000000');
        expect(board.pieceCount).toBe(board.pieces.length);
        expect(board.pieceCount).toBeGreaterThanOrEqual(20);
        expect(board.pieceCount).toBeLessThanOrEqual(90);
        expect(
            Math.abs(totalImageIntersectionArea(board) - board.imageSize.width * board.imageSize.height),
        ).toBeLessThan(2);
        expect(
            board.pieces.some((piece) =>
                globalMaskPoints(piece).some(
                    (point) =>
                        point.x < -1e-6 ||
                        point.y < -1e-6 ||
                        point.x > board.imageSize.width + 1e-6 ||
                        point.y > board.imageSize.height + 1e-6,
                ),
            ),
        ).toBe(true);

        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(piece.mask.length).toBeGreaterThanOrEqual(3);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('generates tabbed monotile geometry', () => {
        const board = generateJigsawBoard(monotileOptions({tabs: true, seed: 'monotile-tabs'}));
        expect(board.backgroundColor).toBe('#000000');
        expect(board.pieces.some((piece) => hasCurvedSegment(piece.mask))).toBe(true);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('adds separate tabs for each long split-side monotile contact', () => {
        const options = monotileOptions({tabs: false, seed: 'monotile-tabs'});
        const untabbed = generateJigsawBoard(options);
        const tabbed = generateJigsawBoard({...options, tabs: true});
        const threshold = monotileSuppressedTabLength(options);
        const contacts = sharedLineContacts(untabbed);
        const splitSide = splitSideContactGroups(contacts)
            .map((group) => group.filter((contact) => contact.length >= threshold))
            .find((group) => group.length >= 2);

        expect(splitSide, 'expected a monotile side shared by at least two long contacts').toBeTruthy();
        for (const contact of splitSide ?? []) {
            expect(
                hasCurvedGeometryForContact(tabbed.pieces[contact.a], contact.start, contact.end),
                contactMessage(contact, contact.a),
            ).toBe(true);
            expect(
                hasCurvedGeometryForContact(tabbed.pieces[contact.b], contact.start, contact.end),
                contactMessage(contact, contact.b),
            ).toBe(true);
        }
    });

    it('does not collapse separate monotile contacts for the same piece pair', () => {
        const options = monotileOptions({tabs: false, seed: 'monotile-tabs'});
        const untabbed = generateJigsawBoard(options);
        const tabbed = generateJigsawBoard({...options, tabs: true});
        const threshold = monotileSuppressedTabLength(options);
        const pairContacts = [...contactsByPiecePair(sharedLineContacts(untabbed)).values()]
            .map((contacts) => contacts.filter((contact) => contact.length >= threshold))
            .find((contacts) => contacts.length >= 2);

        expect(pairContacts, 'expected one monotile piece pair with multiple long contacts').toBeTruthy();
        const first = pairContacts?.[0];
        expect(first).toBeTruthy();
        if (!first) return;
        expect(tabbed.pieces[first.a].neighbors.filter((neighbor) => neighbor.piece === first.b)).toHaveLength(1);
        expect(tabbed.pieces[first.b].neighbors.filter((neighbor) => neighbor.piece === first.a)).toHaveLength(1);
        for (const contact of pairContacts ?? []) {
            expect(
                hasCurvedGeometryForContact(tabbed.pieces[contact.a], contact.start, contact.end),
                contactMessage(contact, contact.a),
            ).toBe(true);
            expect(
                hasCurvedGeometryForContact(tabbed.pieces[contact.b], contact.start, contact.end),
                contactMessage(contact, contact.b),
            ).toBe(true);
        }
    });

    it('keeps very short monotile contacts untabbed', () => {
        const options = monotileOptions({tabs: false, seed: 'monotile-tabs'});
        const untabbed = generateJigsawBoard(options);
        const tabbed = generateJigsawBoard({...options, tabs: true});
        const threshold = monotileSuppressedTabLength(options);
        const contacts = sharedLineContacts(untabbed);
        const shortContact = contacts.find(
            (contact) =>
                contact.length < threshold &&
                !hasLongContactOnSameSide(contacts, contact, contact.a, threshold) &&
                !hasLongContactOnSameSide(contacts, contact, contact.b, threshold) &&
                !hasMergeableLongContact(contacts, contact, threshold) &&
                !hasCurvedGeometryForContact(tabbed.pieces[contact.a], contact.start, contact.end) &&
                !hasCurvedGeometryForContact(tabbed.pieces[contact.b], contact.start, contact.end),
        );

        expect(
            shortContact,
            'expected at least one below-threshold monotile contact to remain visually straight',
        ).toBeTruthy();
    });

    it('uses the monotile tab suppression ratio', () => {
        const options = monotileOptions({tabs: true, seed: 'monotile-tabs'});
        const defaultTabs = generateJigsawBoard(options);
        const suppressed = generateJigsawBoard({...options, suppressTabsBelowEdgeLengthRatio: 1});

        expect(countCurvedPieces(defaultTabs)).toBeGreaterThan(0);
        expect(countCurvedPieces(suppressed)).toBeLessThan(countCurvedPieces(defaultTabs));
    });

    it('joins small clipped monotile pieces into random neighbors', () => {
        const options = monotileOptions({clipToBoard: true, seed: 'monotile-small-drops'});
        const base = generateJigsawBoard(options);
        const dropped = generateJigsawBoard({...options, dropAreaRatio: 1});

        expect(dropped.pieceCount).toBeLessThan(base.pieceCount);
        expect(
            Math.abs(totalImageIntersectionArea(dropped) - dropped.imageSize.width * dropped.imageSize.height),
        ).toBeLessThan(2);
        dropped.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(piece.mask.length).toBeGreaterThanOrEqual(3);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(dropped, index);
        });
    });

    it('ignores monotile small-piece dropping when clipping is disabled', () => {
        const options = monotileOptions({clipToBoard: false, seed: 'monotile-small-drops'});
        expect(generateJigsawBoard({...options, dropAreaRatio: 1})).toEqual(generateJigsawBoard(options));
    });

    it('uses a seed for reproducible monotile crop and tabs', () => {
        const a = generateJigsawBoard(monotileOptions({tabs: true, seed: 1234}));
        const b = generateJigsawBoard(monotileOptions({tabs: true, seed: 1234}));
        const c = generateJigsawBoard(monotileOptions({tabs: true, seed: 5678}));
        expect(a).toEqual(b);
        expect(a.pieces.map((piece) => piece.center)).not.toEqual(c.pieces.map((piece) => piece.center));
    });

    it('generates full hexagonal Voronoi tile geometry around the image bounds', () => {
        const board = generateJigsawBoard(hexVoronoiOptions({seed: 'hex'}));
        expect(board.backgroundColor).toBe('#000000');
        expect(board.pieceCount).toBe(board.pieces.length);
        expect(board.pieceCount).toBeGreaterThanOrEqual(18);
        expect(board.pieceCount).toBeLessThanOrEqual(30);
        expect(
            Math.abs(totalImageIntersectionArea(board) - board.imageSize.width * board.imageSize.height),
        ).toBeLessThan(2);
        expect(
            board.pieces.some((piece) =>
                globalMaskPoints(piece).some(
                    (point) =>
                        point.x < -1e-6 ||
                        point.y < -1e-6 ||
                        point.x > board.imageSize.width + 1e-6 ||
                        point.y > board.imageSize.height + 1e-6,
                ),
            ),
        ).toBe(true);
        expect(board.pieces.some((piece) => piece.mask.length === 6 && piece.neighbors.length === 6)).toBe(true);

        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(piece.mask.length).toBe(6);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('generates tabbed hexagonal Voronoi tile geometry', () => {
        const board = generateJigsawBoard(hexVoronoiOptions({tabs: true, seed: 'hex-tabs'}));
        expect(board.backgroundColor).toBe('#000000');
        expect(board.pieces.some((piece) => hasCurvedSegment(piece.mask))).toBe(true);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('uses a seed for reproducible hexagonal Voronoi offsets and tabs', () => {
        const a = generateJigsawBoard(hexVoronoiOptions({tabs: true, seed: 1234}));
        const b = generateJigsawBoard(hexVoronoiOptions({tabs: true, seed: 1234}));
        const c = generateJigsawBoard(hexVoronoiOptions({tabs: true, seed: 5678}));
        expect(a).toEqual(b);
        expect(a.pieces.map((piece) => piece.center)).not.toEqual(c.pieces.map((piece) => piece.center));
    });

    it('generates concrete Voronoi board geometry', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({shapesAcross: 6, jitterRatio: 0.18, seed: 'voronoi'}));
        expect(board.pieces).toHaveLength(30);
        expect(totalMaskArea(board)).toBeCloseTo(board.imageSize.width * board.imageSize.height, -4);

        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(piece.mask.length).toBeGreaterThanOrEqual(3);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('generates periodic Voronoi torus board geometry', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({
            shapesAcross: 6,
            jitterRatio: 0.18,
            surface: 'torus',
            seed: 'periodic-voronoi',
        }));
        expect(board.surface).toBe('torus');
        expect(board.pieces).toHaveLength(30);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expect(piece.neighbors.length).toBeGreaterThanOrEqual(3);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('generates paired Voronoi mobius board geometry', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({
            shapesAcross: 6,
            jitterRatio: 0.18,
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            seed: 'mobius-voronoi',
        }));
        expect(board.surface).toBe('mobius');
        expect(board.imageSize).toEqual({width: board.surfaceSize.width, height: board.surfaceSize.height * 2});
        expect(board.pieceCount).toBe(60);
        expect(board.pieces).toHaveLength(60);
        expect(totalMaskArea(board)).toBeCloseTo(board.imageSize.width * board.imageSize.height, -4);
        expect(Object.keys(board.mobiusPairs ?? {})).toHaveLength(60);
        expectMirroredMobiusPairMasks(board);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expect(piece.neighbors.length).toBeGreaterThanOrEqual(2);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('generates paired horizontal Voronoi mobius board geometry', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({
            shapesAcross: 6,
            jitterRatio: 0.18,
            surface: 'mobius',
            mobiusOrientation: 'horizontal',
            seed: 'horizontal-mobius-voronoi',
        }));
        expect(board.surface).toBe('mobius');
        expect(board.mobiusOrientation).toBe('horizontal');
        expect(board.imageSize).toEqual({width: board.surfaceSize.width * 2, height: board.surfaceSize.height});
        expect(board.pieceCount).toBe(60);
        expect(board.pieces).toHaveLength(60);
        expect(totalMaskArea(board)).toBeCloseTo(board.imageSize.width * board.imageSize.height, -4);
        expectMirroredMobiusPairMasks(board);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expect(piece.neighbors.length).toBeGreaterThanOrEqual(2);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('generates tabbed paired Voronoi mobius board geometry', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({
            shapesAcross: 6,
            jitterRatio: 0.18,
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            tabs: true,
            seed: 'mobius-voronoi-tabs',
        }));
        expect(board.surface).toBe('mobius');
        expect(board.pieceCount).toBe(60);
        expect(board.pieces).toHaveLength(60);
        expect(Object.keys(board.mobiusPairs ?? {})).toHaveLength(60);
        expect(board.pieces.filter((piece) => hasCurvedSegment(piece.mask)).length).toBeGreaterThan(30);
        expect(totalNeighborCount(board)).toBeLessThan(180);
        expect(board.pieces.slice(0, board.grid.cols).some((piece) => hasCurvedPointAbove(piece, 0))).toBe(true);
        expectMirroredMobiusPairMasks(board);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expect(piece.neighbors.length).toBeGreaterThanOrEqual(2);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('uses a seed for reproducible randomness', () => {
        const a = generateJigsawBoard(squareVoronoiOptions({shapesAcross: 6, jitterRatio: 0.18, tabs: true, seed: 1234}));
        const b = generateJigsawBoard(squareVoronoiOptions({shapesAcross: 6, jitterRatio: 0.18, tabs: true, seed: 1234}));
        const c = generateJigsawBoard(squareVoronoiOptions({shapesAcross: 6, jitterRatio: 0.18, tabs: true, seed: 5678}));

        expect(a).toEqual(b);
        expect(a.pieces.map((piece) => piece.center)).not.toEqual(c.pieces.map((piece) => piece.center));
    });
});

describe('jigsaw SVG serialization', () => {
    it('serializes a piece mask to an SVG path', () => {
        const board = generateJigsawBoard(squareVoronoiOptions());
        expect(svgPathForMask(board.pieces[0].mask, board.pieces[0].center)).toBe(
            'M 0 0 L 180 0 L 180 180 L 0 180 Z',
        );
    });

    it('serializes a board outline SVG with optional bounds', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({tabs: true, seed: 'svg'}));
        const svg = jigsawBoardToSvg(board, {
            title: 'SVG test',
            stroke: '#123456',
            strokeWidth: 1.5,
            showBounds: true,
        });
        expect(svg).toContain('<svg');
        expect(svg).toContain('SVG test outlines');
        expect(svg).toContain('id="jigsaw-deduplicated-edges"');
        expect(svg).toContain('id="jigsaw-pieces"');
        expect(svg).toContain('data-piece="0"');
        expect(svg).toContain('data-edge="0"');
        expect(svg).toContain('stroke="#123456"');
        expect(svg).toContain('<rect');
    });

    it('serializes optional center and tab circle debug layers', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({tabs: true, tabOffset: 1, seed: 'debug'}));
        const tabCircles = jigsawBoardTabCircles(board);
        const svg = jigsawBoardToSvg(board, {
            layers: 'pieces',
            debug: {centers: board.pieces.map((piece) => piece.center), tabCircles},
        });

        expect(tabCircles.length).toBeGreaterThan(0);
        expect(svg).toContain('id="jigsaw-debug"');
        expect([...svg.matchAll(/data-debug="voronoi-centers"/g)]).toHaveLength(1);
        expect([...svg.matchAll(/data-debug="tab-circles"/g)]).toHaveLength(1);
        expect([...svg.matchAll(/<circle /g)]).toHaveLength(board.pieceCount + tabCircles.length);
    });

    it('serializes a deduplicated edge group for cutting', () => {
        const board = generateJigsawBoard(squareVoronoiOptions());
        const svg = jigsawBoardToSvg(board, {title: 'Deduplicated SVG test'});

        expect([...svg.matchAll(/data-piece="/g)]).toHaveLength(12);
        expect([...svg.matchAll(/data-edge="/g)]).toHaveLength(31);
        expect(svg).toContain('<g id="jigsaw-deduplicated-edges" data-layer="deduplicated-edges">');
        expect(svg).toContain('<g id="jigsaw-pieces" data-layer="pieces">');
    });

    it('keeps tabbed shared edges as whole edge paths in the deduplicated group', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({tabs: true, seed: 'tabbed-cut'}));
        const svg = jigsawBoardToSvg(board, {title: 'Tabbed cutting SVG test'});
        const edgePaths = [...svg.matchAll(/<path data-edge="[^"]+" d="([^"]+)"/g)].map((match) => match[1]);

        expect(edgePaths).toHaveLength(31);
        expect(edgePaths.some((path) => (path.match(/ C /g)?.length ?? 0) > 1)).toBe(true);
    });

    it('can serialize only piece paths for lightweight previews', () => {
        const board = generateJigsawBoard(squareVoronoiOptions());
        const svg = jigsawBoardToSvg(board, {title: 'Preview SVG test', layers: 'pieces'});

        expect(svg).toContain('<g id="jigsaw-pieces" data-layer="pieces">');
        expect(svg).not.toContain('id="jigsaw-deduplicated-edges"');
        expect([...svg.matchAll(/data-piece="/g)]).toHaveLength(12);
        expect([...svg.matchAll(/data-edge="/g)]).toHaveLength(0);
    });

    it('serializes full monotile boundary pieces with an expanded SVG viewBox', () => {
        const board = generateJigsawBoard(monotileOptions({seed: 'monotile-svg'}));
        const svg = jigsawBoardToSvg(board, {title: 'Monotile SVG test'});
        const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1]?.split(' ').map(Number);
        expect(viewBox).toHaveLength(4);
        expect(viewBox?.[0]).toBeLessThanOrEqual(0);
        expect(viewBox?.[1]).toBeLessThanOrEqual(0);
        expect((viewBox?.[2] ?? 0) + (viewBox?.[0] ?? 0)).toBeGreaterThanOrEqual(board.imageSize.width);
        expect((viewBox?.[3] ?? 0) + (viewBox?.[1] ?? 0)).toBeGreaterThanOrEqual(board.imageSize.height);
        expect(svg).toContain(`data-piece="${board.pieceCount - 1}"`);
    });

    it('serializes full hexagonal Voronoi boundary pieces with an expanded SVG viewBox', () => {
        const board = generateJigsawBoard(hexVoronoiOptions({seed: 'hex-svg'}));
        const svg = jigsawBoardToSvg(board, {title: 'Hex SVG test'});
        const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1]?.split(' ').map(Number);
        expect(viewBox).toHaveLength(4);
        expect(viewBox?.[0]).toBeLessThanOrEqual(0);
        expect(viewBox?.[1]).toBeLessThanOrEqual(0);
        expect((viewBox?.[2] ?? 0) + (viewBox?.[0] ?? 0)).toBeGreaterThanOrEqual(board.imageSize.width);
        expect((viewBox?.[3] ?? 0) + (viewBox?.[1] ?? 0)).toBeGreaterThanOrEqual(board.imageSize.height);
        expect(svg).toContain(`data-piece="${board.pieceCount - 1}"`);
    });

    it('serializes mobius boards as unwrapped double-height SVGs', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({surface: 'mobius', mobiusOrientation: 'vertical'}));
        const svg = jigsawBoardToSvg(board, {title: 'Mobius SVG test'});

        expect(board.surfaceSize).toEqual({width: 720, height: 540});
        expect(board.imageSize).toEqual({width: 720, height: 1080});
        expect(svg).toContain('viewBox="0 0 720 1080"');
        expect(svg).toContain('width="720" height="1080"');
        expect(svg).toContain('data-piece="23"');
    });
});

describe('jigsaw component border paths', () => {
    it('tags generated shared mask edges with matching edge ids on neighboring pieces', () => {
        const board = generateJigsawBoard(squareVoronoiOptions());

        expect(commonEdgeIds(board, 0, 1).size).toBeGreaterThan(0);
        expect(commonEdgeIds(board, 0, 4).size).toBeGreaterThan(0);
    });

    it('keeps disconnected pieces on their full border paths', () => {
        const board = generateJigsawBoard(squareVoronoiOptions());
        const paths = componentOuterBorderPaths(board, board.pieces.map((_piece, index) => [index]));

        expect(paths.get(0)).toBe(localPiecePath(board, 0));
    });

    it('hides a shared edge between pieces in the same component', () => {
        const board = generateJigsawBoard(squareVoronoiOptions());
        const paths = componentOuterBorderPaths(board, [[0, 1], ...board.pieces.slice(2).map((_piece, index) => [index + 2])]);

        expect(commonEdgeIds(board, 0, 1).size).toBeGreaterThan(0);
        expect(paths.get(0)).not.toBe(localPiecePath(board, 0));
        expect(paths.get(1)).not.toBe(localPiecePath(board, 1));
    });

    it('leaves only the outside border for a fully connected rectangular board', () => {
        const board = generateJigsawBoard(squareVoronoiOptions());
        const paths = componentOuterBorderPaths(board, [board.pieces.map((_piece, index) => index)]);

        expect(paths.get(5)).toBe('');
        expect(paths.get(0)).not.toBe('');
        expect(paths.get(11)).not.toBe('');
    });

    it('suppresses every cubic segment for a connected tabbed shared edge', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({tabs: true, seed: 'tabbed-component-border'}));
        const [a, b] = firstNeighborPairWithCurvedSharedEdge(board);
        const hiddenEdgeIds = commonEdgeIds(board, a, b);
        const paths = componentOuterBorderPaths(board, [[a, b]]);
        const fullCubicCount = countCubicCommands(localPiecePath(board, a));
        const hiddenCubicCount = board.pieces[a].mask.filter(
            (segment) => segment.type === 'Cubic' && segment.edgeId && hiddenEdgeIds.has(segment.edgeId),
        ).length;

        expect(hiddenCubicCount).toBeGreaterThan(0);
        expect(countCubicCommands(paths.get(a) ?? '')).toBe(fullCubicCount - hiddenCubicCount);
    });

    it('tags torus wrap edges so connected seam neighbors hide as internal borders', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({surface: 'torus'}));
        const paths = componentOuterBorderPaths(board, [[0, 3]]);

        expect(commonEdgeIds(board, 0, 3).size).toBeGreaterThan(0);
        expect(paths.get(0)).not.toBe(localPiecePath(board, 0));
        expect(paths.get(3)).not.toBe(localPiecePath(board, 3));
    });

    it('tags mobius seam edges on generated neighbor pieces', () => {
        const board = generateJigsawBoard(squareVoronoiOptions({
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            shapesAcross: 6,
            jitterRatio: 0.18,
            seed: 'mobius-component-border',
        }));
        const seam = mobiusSeamNeighborPair(board);

        expect(seam).toBeTruthy();
        expect(commonEdgeIds(board, seam![0], seam![1]).size).toBeGreaterThan(0);
    });

    it('falls back to geometry matching for legacy boards without edge ids', () => {
        const board = stripEdgeIds(generateJigsawBoard(squareVoronoiOptions()));
        const paths = componentOuterBorderPaths(board, [[0, 1]]);

        expect(paths.get(0)).not.toBe(localPiecePath(board, 0));
        expect(paths.get(1)).not.toBe(localPiecePath(board, 1));
    });
});

function localPiecePath(board: ReturnType<typeof generateJigsawBoard>, piece: number) {
    const pieceData = board.pieces[piece];
    return svgPathForMask(pieceData.mask, {x: -pieceData.bounds.left, y: -pieceData.bounds.top});
}

function commonEdgeIds(board: ReturnType<typeof generateJigsawBoard>, a: number, b: number) {
    const left = edgeIdsForPiece(board, a);
    const right = edgeIdsForPiece(board, b);
    return new Set([...left].filter((edgeId) => right.has(edgeId)));
}

function edgeIdsForPiece(board: ReturnType<typeof generateJigsawBoard>, piece: number) {
    return new Set(board.pieces[piece].mask.flatMap((segment) => (segment.edgeId ? [segment.edgeId] : [])));
}

function firstNeighborPairWithCurvedSharedEdge(board: ReturnType<typeof generateJigsawBoard>): [number, number] {
    for (let piece = 0; piece < board.pieces.length; piece++) {
        for (const neighbor of board.pieces[piece].neighbors) {
            if (neighbor.piece <= piece) continue;
            const ids = commonEdgeIds(board, piece, neighbor.piece);
            if (
                board.pieces[piece].mask.some(
                    (segment) => segment.type === 'Cubic' && segment.edgeId && ids.has(segment.edgeId),
                )
            ) {
                return [piece, neighbor.piece];
            }
        }
    }
    throw new Error('Expected a tabbed shared edge.');
}

function mobiusSeamNeighborPair(board: ReturnType<typeof generateJigsawBoard>): [number, number] | null {
    const split = board.pieces.length / 2;
    for (let piece = 0; piece < board.pieces.length; piece++) {
        const neighbor = board.pieces[piece].neighbors.find((entry) => {
            const crossesMirrorBand = (piece < split && entry.piece >= split) || (piece >= split && entry.piece < split);
            return crossesMirrorBand && commonEdgeIds(board, piece, entry.piece).size > 0;
        });
        if (neighbor) return [piece, neighbor.piece];
    }
    return null;
}

function countCubicCommands(path: string) {
    return path.match(/(?:^| )C /g)?.length ?? 0;
}

function stripEdgeIds(board: ReturnType<typeof generateJigsawBoard>): ReturnType<typeof generateJigsawBoard> {
    return {
        ...board,
        pieces: board.pieces.map((piece) => ({
            ...piece,
            mask: piece.mask.map((segment) => {
                if (segment.type === 'Cubic') {
                    const {edgeId: _edgeId, ...rest} = segment;
                    return rest;
                }
                if (segment.type === 'Quadratic') {
                    const {edgeId: _edgeId, ...rest} = segment;
                    return rest;
                }
                const {edgeId: _edgeId, ...rest} = segment;
                return rest;
            }),
        })),
    };
}

function expectReciprocalNeighbors(board: ReturnType<typeof generateJigsawBoard>, index: number) {
    board.pieces[index].neighbors.forEach((neighbor) => {
        const reverse = board.pieces[neighbor.piece].neighbors.find((entry) => entry.piece === index);
        expect(reverse).toBeTruthy();
        const expectedReverse = reverseOffsetForFlip(neighbor.offset, neighbor.flip);
        expect(reverse?.offset.x).toBeCloseTo(expectedReverse.x);
        expect(reverse?.offset.y).toBeCloseTo(expectedReverse.y);
        expect(normalizedFlip(reverse?.flip)).toEqual(normalizedFlip(neighbor.flip));
    });
}

function expectMirroredMobiusPairMasks(board: ReturnType<typeof generateJigsawBoard>) {
    expect(board.mobiusPairs).toBeTruthy();
    for (const [pieceKey, paired] of Object.entries(board.mobiusPairs ?? {})) {
        const pieceIndex = Number(pieceKey);
        if (!Number.isInteger(pieceIndex) || pieceIndex > paired) continue;
        expect(
            pointsClose(mirrorMobiusGlobalPoint(board.pieces[pieceIndex].center, board), board.pieces[paired].center),
        ).toBe(true);
        expect(
            pathsMatchCyclically(
                drawableSegments(board.pieces[paired].mask, board.pieces[paired].center),
                mirroredPath(board.pieces[pieceIndex].mask, board.pieces[pieceIndex].center, board),
            ),
            `piece ${pieceIndex} should mirror paired piece ${paired}`,
        ).toBe(true);
    }
}

type DrawableSegment =
    | {type: 'Line'; from: {x: number; y: number}; to: {x: number; y: number}; edgeId?: string}
    | {
          type: 'Cubic';
          from: {x: number; y: number};
          control1: {x: number; y: number};
          control2: {x: number; y: number};
          to: {x: number; y: number};
          edgeId?: string;
      }
    | {type: 'Quadratic'; from: {x: number; y: number}; control: {x: number; y: number}; to: {x: number; y: number}; edgeId?: string};

function drawableSegments(mask: PathSegment[], center: {x: number; y: number} = {x: 0, y: 0}): DrawableSegment[] {
    return mask.slice(1).map((segment, index) => {
        const from = addPoints(mask[index].to, center);
        return segment.type === 'Cubic'
            ? {
                  ...segment,
                  from,
                  control1: addPoints(segment.control1, center),
                  control2: addPoints(segment.control2, center),
                  to: addPoints(segment.to, center),
              }
            : segment.type === 'Quadratic'
              ? {...segment, from, control: addPoints(segment.control, center), to: addPoints(segment.to, center)}
              : {...segment, from, to: addPoints(segment.to, center)};
    });
}

function tabRadiiByEdge(board: ReturnType<typeof generateJigsawBoard>) {
    return new Map(jigsawBoardTabCircles(board).map((circle) => [circle.edgeId, circle.radius]));
}

function expectTabRadiusScale(base: Map<string, number>, scaled: Map<string, number>, expectedScale: number) {
    expect(scaled.size).toBe(base.size);
    for (const [edgeId, radius] of scaled) {
        expect(radius).toBeCloseTo((base.get(edgeId) ?? Number.NaN) * expectedScale, 8);
    }
}

type SampledPathEdge = {
    from: {x: number; y: number};
    to: {x: number; y: number};
    maskSegment: number;
};

type SampledSelfIntersection = {
    first: number;
    second: number;
    firstMaskSegment: number;
    secondMaskSegment: number;
    point: {x: number; y: number};
};

function sampledPieceSelfIntersection(
    piece: JigsawPiece,
    samplesPerCurve: number,
): SampledSelfIntersection | null {
    const edges = sampledPathEdges(piece.mask, piece.center, samplesPerCurve);
    for (let first = 0; first < edges.length; first++) {
        for (let second = first + 1; second < edges.length; second++) {
            if (sampledEdgesAreAdjacent(first, second, edges.length)) continue;
            const point = strictSegmentIntersection(edges[first].from, edges[first].to, edges[second].from, edges[second].to);
            if (!point) continue;
            return {
                first,
                second,
                firstMaskSegment: edges[first].maskSegment,
                secondMaskSegment: edges[second].maskSegment,
                point,
            };
        }
    }
    return null;
}

function sampledPathEdges(mask: PathSegment[], center: {x: number; y: number}, samplesPerCurve: number) {
    const first = mask[0];
    if (!first) return [];
    const result: SampledPathEdge[] = [];
    const start = addPoints(first.to, center);
    let current = start;
    for (let index = 1; index < mask.length; index++) {
        const segment = mask[index];
        const samples = sampledSegmentPoints(current, segment, center, samplesPerCurve);
        for (const point of samples) {
            pushSampledPathEdge(result, current, point, index);
            current = point;
        }
    }
    if (!pointsClose(current, start)) {
        pushSampledPathEdge(result, current, start, 0);
    }
    return result;
}

function sampledSegmentPoints(
    from: {x: number; y: number},
    segment: PathSegment,
    center: {x: number; y: number},
    samplesPerCurve: number,
) {
    if (segment.type === 'Line') return [addPoints(segment.to, center)];
    const samples: Array<{x: number; y: number}> = [];
    const count = Math.max(1, Math.floor(samplesPerCurve));
    if (segment.type === 'Quadratic') {
        const control = addPoints(segment.control, center);
        const to = addPoints(segment.to, center);
        for (let sample = 1; sample <= count; sample++) {
            samples.push(quadraticPoint(from, control, to, sample / count));
        }
        return samples;
    }
    const control1 = addPoints(segment.control1, center);
    const control2 = addPoints(segment.control2, center);
    const to = addPoints(segment.to, center);
    for (let sample = 1; sample <= count; sample++) {
        samples.push(cubicPoint(from, control1, control2, to, sample / count));
    }
    return samples;
}

function pushSampledPathEdge(
    result: SampledPathEdge[],
    from: {x: number; y: number},
    to: {x: number; y: number},
    maskSegment: number,
) {
    if (distancePoints(from, to) <= 1e-7) return;
    result.push({from, to, maskSegment});
}

function sampledEdgesAreAdjacent(first: number, second: number, count: number) {
    return second === first + 1 || (first === 0 && second === count - 1);
}

function strictSegmentIntersection(
    a: {x: number; y: number},
    b: {x: number; y: number},
    c: {x: number; y: number},
    d: {x: number; y: number},
) {
    const denominator = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
    if (Math.abs(denominator) <= 1e-9) return null;
    const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / denominator;
    const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / denominator;
    const epsilon = 1e-5;
    if (t <= epsilon || t >= 1 - epsilon || u <= epsilon || u >= 1 - epsilon) return null;
    return {x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t};
}

function quadraticPoint(
    from: {x: number; y: number},
    control: {x: number; y: number},
    to: {x: number; y: number},
    t: number,
) {
    const u = 1 - t;
    return {
        x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
        y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
    };
}

function cubicPoint(
    from: {x: number; y: number},
    control1: {x: number; y: number},
    control2: {x: number; y: number},
    to: {x: number; y: number},
    t: number,
) {
    const u = 1 - t;
    return {
        x:
            u * u * u * from.x +
            3 * u * u * t * control1.x +
            3 * u * t * t * control2.x +
            t * t * t * to.x,
        y:
            u * u * u * from.y +
            3 * u * u * t * control1.y +
            3 * u * t * t * control2.y +
            t * t * t * to.y,
    };
}

function intersectionMessage(intersection: SampledSelfIntersection | null) {
    if (!intersection) return '';
    return [
        `sample edges ${intersection.first}:${intersection.second}`,
        `mask segments ${intersection.firstMaskSegment}:${intersection.secondMaskSegment}`,
        `at ${intersection.point.x.toFixed(3)},${intersection.point.y.toFixed(3)}`,
    ].join(' ');
}

function mirroredPath(
    mask: PathSegment[],
    center: {x: number; y: number},
    board: ReturnType<typeof generateJigsawBoard>,
) {
    return drawableSegments(mask, center)
        .map((segment) => transformSegmentForMobiusPair(segment, board))
        .reverse()
        .map(reverseSegment);
}

function transformSegmentForMobiusPair(
    segment: DrawableSegment,
    board: ReturnType<typeof generateJigsawBoard>,
): DrawableSegment {
    if (segment.type === 'Cubic') {
        return {
            type: 'Cubic',
            from: mirrorMobiusGlobalPoint(segment.from, board),
            control1: mirrorMobiusGlobalPoint(segment.control1, board),
            control2: mirrorMobiusGlobalPoint(segment.control2, board),
            to: mirrorMobiusGlobalPoint(segment.to, board),
        };
    }
    if (segment.type === 'Quadratic') {
        return {
            type: 'Quadratic',
            from: mirrorMobiusGlobalPoint(segment.from, board),
            control: mirrorMobiusGlobalPoint(segment.control, board),
            to: mirrorMobiusGlobalPoint(segment.to, board),
        };
    }
    return {
        type: 'Line',
        from: mirrorMobiusGlobalPoint(segment.from, board),
        to: mirrorMobiusGlobalPoint(segment.to, board),
    };
}

function reverseSegment(segment: DrawableSegment): DrawableSegment {
    if (segment.type === 'Cubic') {
        return {
            type: 'Cubic',
            from: segment.to,
            control1: segment.control2,
            control2: segment.control1,
            to: segment.from,
        };
    }
    if (segment.type === 'Quadratic') {
        return {
            type: 'Quadratic',
            from: segment.to,
            control: segment.control,
            to: segment.from,
        };
    }
    return {type: 'Line', from: segment.to, to: segment.from};
}

function pathsMatchCyclically(actual: DrawableSegment[], expected: DrawableSegment[]) {
    if (actual.length !== expected.length) return false;
    return actual.some((_, offset) =>
        expected.every((segment, index) => segmentsMatch(actual[(index + offset) % actual.length], segment)),
    );
}

function segmentsMatch(actual: DrawableSegment, expected: DrawableSegment) {
    if (actual.type !== expected.type) return false;
    if (!pointsClose(actual.from, expected.from) || !pointsClose(actual.to, expected.to)) return false;
    if (actual.type === 'Cubic' && expected.type === 'Cubic') {
        return pointsClose(actual.control1, expected.control1) && pointsClose(actual.control2, expected.control2);
    }
    if (actual.type === 'Quadratic' && expected.type === 'Quadratic') {
        return pointsClose(actual.control, expected.control);
    }
    return true;
}

function mirrorMobiusGlobalPoint(
    point: {x: number; y: number},
    board: Pick<ReturnType<typeof generateJigsawBoard>, 'imageSize' | 'surfaceSize' | 'mobiusOrientation'>,
) {
    if (board.mobiusOrientation === 'horizontal') {
        return {x: point.x + board.surfaceSize.width, y: board.imageSize.height - point.y};
    }
    return {x: board.imageSize.width - point.x, y: point.y + board.surfaceSize.height};
}

function addPoints(a: {x: number; y: number}, b: {x: number; y: number}) {
    return {x: a.x + b.x, y: a.y + b.y};
}

function pointsClose(a: {x: number; y: number}, b: {x: number; y: number}) {
    return Math.abs(a.x - b.x) <= 1e-4 && Math.abs(a.y - b.y) <= 1e-4;
}

function reverseOffsetForFlip(offset: {x: number; y: number}, flip: {x: boolean; y: boolean} | undefined) {
    return {
        x: flip?.x ? offset.x : -offset.x,
        y: flip?.y ? offset.y : -offset.y,
    };
}

function normalizedFlip(flip: {x: boolean; y: boolean} | undefined) {
    return flip ?? {x: false, y: false};
}

type SharedLineContact = {
    a: number;
    b: number;
    aEdge: number;
    bEdge: number;
    start: {x: number; y: number};
    end: {x: number; y: number};
    length: number;
};

function sharedLineContacts(board: ReturnType<typeof generateJigsawBoard>): SharedLineContact[] {
    const pieceEdges = board.pieces.map((piece) =>
        drawableSegments(piece.mask, piece.center).flatMap((segment, index) =>
            segment.type === 'Line' ? [{from: segment.from, to: segment.to, index}] : [],
        ),
    );
    const contacts: SharedLineContact[] = [];
    for (let a = 0; a < pieceEdges.length; a++) {
        for (let b = a + 1; b < pieceEdges.length; b++) {
            for (const aEdge of pieceEdges[a]) {
                for (const bEdge of pieceEdges[b]) {
                    const overlap = lineSegmentOverlap(aEdge.from, aEdge.to, bEdge.from, bEdge.to);
                    if (!overlap) continue;
                    const length = distancePoints(overlap.start, overlap.end);
                    if (length <= 1e-4) continue;
                    contacts.push({a, b, aEdge: aEdge.index, bEdge: bEdge.index, ...overlap, length});
                }
            }
        }
    }
    return contacts;
}

function splitSideContactGroups(contacts: SharedLineContact[]) {
    const groups = new Map<string, {piece: number; contacts: SharedLineContact[]}>();
    for (const contact of contacts) {
        for (const [piece, edge] of [
            [contact.a, contact.aEdge],
            [contact.b, contact.bEdge],
        ] as const) {
            const key = `${piece}:${edge}`;
            const group = groups.get(key) ?? {piece, contacts: []};
            group.contacts.push(contact);
            groups.set(key, group);
        }
    }
    return [...groups.values()]
        .filter(
            (group) =>
                new Set(group.contacts.map((contact) => (contact.a === group.piece ? contact.b : contact.a))).size >=
                2,
        )
        .map((group) => group.contacts);
}

function contactsByPiecePair(contacts: SharedLineContact[]) {
    const groups = new Map<string, SharedLineContact[]>();
    for (const contact of contacts) {
        const key = contact.a < contact.b ? `${contact.a}:${contact.b}` : `${contact.b}:${contact.a}`;
        const group = groups.get(key) ?? [];
        group.push(contact);
        groups.set(key, group);
    }
    return groups;
}

function hasLongContactOnSameSide(
    contacts: SharedLineContact[],
    target: SharedLineContact,
    piece: number,
    threshold: number,
) {
    const targetEdge = contactEdgeForPiece(target, piece);
    return contacts.some(
        (contact) =>
            contact !== target &&
            contact.length >= threshold &&
            contactEdgeForPiece(contact, piece) === targetEdge,
    );
}

function contactEdgeForPiece(contact: SharedLineContact, piece: number) {
    if (contact.a === piece) return contact.aEdge;
    if (contact.b === piece) return contact.bEdge;
    return null;
}

function hasMergeableLongContact(contacts: SharedLineContact[], target: SharedLineContact, threshold: number) {
    return contacts.some(
        (contact) =>
            contact !== target &&
            contact.a === target.a &&
            contact.b === target.b &&
            contact.length >= threshold &&
            contactsAreCollinear(target, contact) &&
            contactsTouchOrOverlap(target, contact),
    );
}

function contactsAreCollinear(a: SharedLineContact, b: SharedLineContact) {
    return pointOnInfiniteLine(b.start, a.start, a.end) && pointOnInfiniteLine(b.end, a.start, a.end);
}

function pointOnInfiniteLine(point: {x: number; y: number}, start: {x: number; y: number}, end: {x: number; y: number}) {
    const segment = subtractPoints(end, start);
    const relative = subtractPoints(point, start);
    const length = Math.hypot(segment.x, segment.y);
    return length > 1e-8 && Math.abs(segment.x * relative.y - segment.y * relative.x) <= 1e-4 * length;
}

function contactsTouchOrOverlap(a: SharedLineContact, b: SharedLineContact) {
    const line = testLine(a.start, a.end);
    if (!line) return false;
    const aMin = Math.min(dotPoints(a.start, line.direction), dotPoints(a.end, line.direction));
    const aMax = Math.max(dotPoints(a.start, line.direction), dotPoints(a.end, line.direction));
    const bMin = Math.min(dotPoints(b.start, line.direction), dotPoints(b.end, line.direction));
    const bMax = Math.max(dotPoints(b.start, line.direction), dotPoints(b.end, line.direction));
    return bMin <= aMax + 1e-4 && bMax + 1e-4 >= aMin;
}

function hasCurvedGeometryForContact(
    piece: JigsawPiece,
    start: {x: number; y: number},
    end: {x: number; y: number},
) {
    const line = testLine(start, end);
    if (!line) return false;
    const min = Math.min(dotPoints(start, line.direction), dotPoints(end, line.direction));
    const max = Math.max(dotPoints(start, line.direction), dotPoints(end, line.direction));
    const length = max - min;
    const inset = (max - min) * 0.2;
    const centerMin = min + inset;
    const centerMax = max - inset;

    return drawableSegments(piece.mask, piece.center).some((segment) => {
        if (segment.type === 'Line') return false;
        return segmentPoints(segment).some((point) => {
            const projection = dotPoints(point, line.direction);
            const distanceFromLine = Math.abs(dotPoints(point, line.normal) - line.offset);
            return (
                projection >= centerMin - 1e-4 &&
                projection <= centerMax + 1e-4 &&
                distanceFromLine > 0.5 &&
                distanceFromLine <= length * 0.75
            );
        });
    });
}

function segmentPoints(segment: DrawableSegment) {
    if (segment.type === 'Cubic') return [segment.from, segment.control1, segment.control2, segment.to];
    if (segment.type === 'Quadratic') return [segment.from, segment.control, segment.to];
    return [segment.from, segment.to];
}

function monotileSuppressedTabLength(options: JigsawMonotileBoardOptions) {
    return (options.imageSize.width / options.shapesAcross) * options.suppressTabsBelowEdgeLengthRatio;
}

function contactMessage(contact: SharedLineContact, piece: number) {
    return [
        `piece ${piece} contact ${contact.a}:${contact.b}`,
        `edges ${contact.aEdge}:${contact.bEdge}`,
        `length ${contact.length.toFixed(3)}`,
        `from ${contact.start.x.toFixed(3)},${contact.start.y.toFixed(3)}`,
        `to ${contact.end.x.toFixed(3)},${contact.end.y.toFixed(3)}`,
    ].join(' ');
}

function lineSegmentOverlap(
    a1: {x: number; y: number},
    a2: {x: number; y: number},
    b1: {x: number; y: number},
    b2: {x: number; y: number},
): {start: {x: number; y: number}; end: {x: number; y: number}} | null {
    const ax = a2.x - a1.x;
    const ay = a2.y - a1.y;
    const bx = b2.x - b1.x;
    const by = b2.y - b1.y;
    const aLength = Math.hypot(ax, ay);
    const bLength = Math.hypot(bx, by);
    if (aLength <= 1e-8 || bLength <= 1e-8) return null;
    if (Math.abs(ax * by - ay * bx) > 1e-5 * aLength * bLength) return null;
    if (Math.abs(ax * (b1.y - a1.y) - ay * (b1.x - a1.x)) > 1e-5 * aLength) return null;

    const axis = Math.abs(ax) >= Math.abs(ay) ? 'x' : 'y';
    const overlapStart = Math.max(Math.min(a1[axis], a2[axis]), Math.min(b1[axis], b2[axis]));
    const overlapEnd = Math.min(Math.max(a1[axis], a2[axis]), Math.max(b1[axis], b2[axis]));
    if (overlapEnd - overlapStart <= 1e-5) return null;

    return {
        start: pointOnAxis(a1, a2, axis, overlapStart),
        end: pointOnAxis(a1, a2, axis, overlapEnd),
    };
}

function pointOnAxis(
    a: {x: number; y: number},
    b: {x: number; y: number},
    axis: 'x' | 'y',
    value: number,
) {
    const denominator = b[axis] - a[axis];
    const t = Math.abs(denominator) < 1e-12 ? 0 : (value - a[axis]) / denominator;
    return {x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t};
}

function testLine(start: {x: number; y: number}, end: {x: number; y: number}) {
    const delta = subtractPoints(end, start);
    const length = Math.hypot(delta.x, delta.y);
    if (length <= 1e-8) return null;
    const direction = {x: delta.x / length, y: delta.y / length};
    const normal = {x: -direction.y, y: direction.x};
    return {direction, normal, offset: dotPoints(start, normal)};
}

function subtractPoints(a: {x: number; y: number}, b: {x: number; y: number}) {
    return {x: a.x - b.x, y: a.y - b.y};
}

function dotPoints(a: {x: number; y: number}, b: {x: number; y: number}) {
    return a.x * b.x + a.y * b.y;
}

function distancePoints(a: {x: number; y: number}, b: {x: number; y: number}) {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

function expectFinitePieceGeometry(piece: JigsawPiece) {
    expect(Number.isFinite(piece.center.x)).toBe(true);
    expect(Number.isFinite(piece.center.y)).toBe(true);
    expect(piece.bounds.width).toBeGreaterThan(0);
    expect(piece.bounds.height).toBeGreaterThan(0);
}

function hasCurvedSegment(mask: PathSegment[]) {
    return mask.some((segment) => segment.type === 'Cubic' || segment.type === 'Quadratic');
}

function countCurvedPieces(board: ReturnType<typeof generateJigsawBoard>) {
    return board.pieces.filter((piece) => hasCurvedSegment(piece.mask)).length;
}

function maxTabProtrusionBeyondCell(board: ReturnType<typeof generateJigsawBoard>, cellSize: number) {
    return Math.max(
        0,
        ...board.pieces.flatMap((piece) => {
            const left = piece.center.x - cellSize / 2;
            const right = piece.center.x + cellSize / 2;
            const top = piece.center.y - cellSize / 2;
            const bottom = piece.center.y + cellSize / 2;
            return drawableSegments(piece.mask, piece.center).flatMap((segment) => {
                if (segment.type === 'Line') return [];
                return segmentPoints(segment).map((point) =>
                    Math.max(left - point.x, point.x - right, top - point.y, point.y - bottom),
                );
            });
        }),
    );
}

function hasCurvedPointAbove(piece: JigsawPiece, y: number) {
    return piece.mask.some((segment) => {
        if (segment.type === 'Cubic') {
            return [segment.control1, segment.control2, segment.to].some((point) => point.y + piece.center.y < y);
        }
        if (segment.type === 'Quadratic') {
            return [segment.control, segment.to].some((point) => point.y + piece.center.y < y);
        }
        return false;
    });
}

function maskFitsBounds(piece: JigsawPiece) {
    const bounds = boundsForMask(piece.mask);
    return (
        bounds.left >= piece.bounds.left - 1e-6 &&
        bounds.top >= piece.bounds.top - 1e-6 &&
        bounds.left + bounds.width <= piece.bounds.left + piece.bounds.width + 1e-6 &&
        bounds.top + bounds.height <= piece.bounds.top + piece.bounds.height + 1e-6
    );
}

function boundsForMask(mask: PathSegment[]) {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const segment of mask) {
        const points =
            segment.type === 'Cubic'
                ? [segment.control1, segment.control2, segment.to]
                : segment.type === 'Quadratic'
                  ? [segment.control, segment.to]
                  : [segment.to];
        for (const point of points) {
            left = Math.min(left, point.x);
            right = Math.max(right, point.x);
            top = Math.min(top, point.y);
            bottom = Math.max(bottom, point.y);
        }
    }
    return {left, top, width: right - left, height: bottom - top};
}

function totalMaskArea(board: ReturnType<typeof generateJigsawBoard>) {
    return board.pieces.reduce((sum, piece) => sum + polygonArea(piece.mask.map((segment) => segment.to)), 0);
}

function totalImageIntersectionArea(board: ReturnType<typeof generateJigsawBoard>) {
    return board.pieces.reduce(
        (sum, piece) => sum + polygonArea(clipPolygonToImage(globalMaskPoints(piece), board.imageSize)),
        0,
    );
}

function globalMaskPoints(piece: JigsawPiece) {
    return piece.mask.map((segment) => ({
        x: segment.to.x + piece.center.x,
        y: segment.to.y + piece.center.y,
    }));
}

function clipPolygonToImage(polygon: Array<{x: number; y: number}>, size: {width: number; height: number}) {
    return clipRight(clipBottom(clipLeft(clipTop(polygon, 0), 0), size.height), size.width);
}

function clipTop(polygon: Array<{x: number; y: number}>, top: number) {
    return clipToBoundary(polygon, (point) => point.y >= top, (a, b) => {
        const t = (top - a.y) / (b.y - a.y);
        return {x: a.x + (b.x - a.x) * t, y: top};
    });
}

function clipBottom(polygon: Array<{x: number; y: number}>, bottom: number) {
    return clipToBoundary(polygon, (point) => point.y <= bottom, (a, b) => {
        const t = (bottom - a.y) / (b.y - a.y);
        return {x: a.x + (b.x - a.x) * t, y: bottom};
    });
}

function clipLeft(polygon: Array<{x: number; y: number}>, left: number) {
    return clipToBoundary(polygon, (point) => point.x >= left, (a, b) => {
        const t = (left - a.x) / (b.x - a.x);
        return {x: left, y: a.y + (b.y - a.y) * t};
    });
}

function clipRight(polygon: Array<{x: number; y: number}>, right: number) {
    return clipToBoundary(polygon, (point) => point.x <= right, (a, b) => {
        const t = (right - a.x) / (b.x - a.x);
        return {x: right, y: a.y + (b.y - a.y) * t};
    });
}

function clipToBoundary(
    polygon: Array<{x: number; y: number}>,
    inside: (point: {x: number; y: number}) => boolean,
    intersection: (a: {x: number; y: number}, b: {x: number; y: number}) => {x: number; y: number},
) {
    const result: Array<{x: number; y: number}> = [];
    for (let index = 0; index < polygon.length; index++) {
        const current = polygon[index];
        const previous = polygon[(index + polygon.length - 1) % polygon.length];
        const currentInside = inside(current);
        const previousInside = inside(previous);
        if (currentInside !== previousInside) result.push(intersection(previous, current));
        if (currentInside) result.push(current);
    }
    return result;
}

function totalNeighborCount(board: ReturnType<typeof generateJigsawBoard>) {
    return board.pieces.reduce((sum, piece) => sum + piece.neighbors.length, 0) / 2;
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
