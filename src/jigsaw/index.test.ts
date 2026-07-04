import {describe, expect, it} from 'vitest';
import {
    generateJigsawBoard,
    gridForPieceCount,
    isJigsawPieceCount,
    isJigsawSurface,
    jigsawBoardToSvg,
    svgPathForMask,
    type JigsawPiece,
    type JigsawPieceCount,
    type PathSegment,
} from './index';

describe('jigsaw board generation', () => {
    it.each([
        [12, 4, 3],
        [30, 6, 5],
        [60, 10, 6],
        [120, 15, 8],
        [600, 30, 20],
        [1000, 40, 25],
    ] satisfies Array<[JigsawPieceCount, number, number]>)(
        'generates a %s-piece %sx%s rectangular board',
        (pieceCount, cols, rows) => {
            const board = generateJigsawBoard(pieceCount);
            expect(board.pieceCount).toBe(pieceCount);
            expect(board.grid).toEqual({cols, rows});
            expect(board.pieces).toHaveLength(pieceCount);
            expect(gridForPieceCount(pieceCount)).toEqual({cols, rows});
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

    it('generates arbitrary rectangular grids', () => {
        const board = generateJigsawBoard({grid: {cols: 7, rows: 2}, imageSize: {width: 700, height: 200}});
        expect(board.pieceCount).toBe(14);
        expect(board.grid).toEqual({cols: 7, rows: 2});
        expect(board.pieces).toHaveLength(14);
        expect(board.pieces[0].bounds).toEqual({
            left: -50,
            top: -50,
            width: 100,
            height: 100,
        });
    });

    it('defaults plane boards by omitting the surface field', () => {
        const board = generateJigsawBoard(12);
        expect(isJigsawSurface('plane')).toBe(true);
        expect(isJigsawSurface('torus')).toBe(true);
        expect(isJigsawSurface('mobius')).toBe(true);
        expect(isJigsawSurface('sphere')).toBe(false);
        expect(board.surface).toBeUndefined();
    });

    it('generates rectangular torus boards with wrapped neighbors and shortest offsets', () => {
        const board = generateJigsawBoard(12, {surface: 'torus'});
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

    it('generates rectangular mobius boards with full-image paired pieces', () => {
        const board = generateJigsawBoard(12, {surface: 'mobius', mobiusOrientation: 'vertical'});
        expect(board.surface).toBe('mobius');
        expect(board.mobiusOrientation).toBe('vertical');
        expect(board.surfaceSize).toEqual({width: 720, height: 540});
        expect(board.imageSize).toEqual({width: 720, height: 1080});
        expect(board.pieceCount).toBe(24);
        expect(board.pieces).toHaveLength(24);
        expect(board.grid).toEqual({cols: 4, rows: 6});
        expect(board.mobiusPairs?.['0']).toBe(15);
        expect(board.mobiusPairs?.['15']).toBe(0);
        expect(board.mobiusPairs?.['1']).toBe(14);
        expect(board.mobiusPairs?.['14']).toBe(1);

        const topLoop = board.pieces[0].neighbors.find((neighbor) => neighbor.piece === 20);
        const bottomLoop = board.pieces[20].neighbors.find((neighbor) => neighbor.piece === 0);
        expect(topLoop?.offset.x).toBeCloseTo(0);
        expect(topLoop?.offset.y).toBeCloseTo(-180);
        expect(topLoop?.flip).toBeUndefined();
        expect(bottomLoop?.offset.x).toBeCloseTo(0);
        expect(bottomLoop?.offset.y).toBeCloseTo(180);
        expect(bottomLoop?.flip).toBeUndefined();

        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('defaults stock rectangular mobius boards to horizontal orientation', () => {
        const board = generateJigsawBoard(12, {surface: 'mobius'});
        expect(board.surface).toBe('mobius');
        expect(board.mobiusOrientation).toBe('horizontal');
        expect(board.surfaceSize).toEqual({width: 720, height: 540});
        expect(board.imageSize).toEqual({width: 1440, height: 540});
        expect(board.pieceCount).toBe(24);
        expect(board.grid).toEqual({cols: 8, rows: 3});
        expect(board.mobiusPairs?.['0']).toBe(20);
        expect(board.mobiusPairs?.['20']).toBe(0);

        const rightLoop = board.pieces[7].neighbors.find((neighbor) => neighbor.piece === 0);
        const leftLoop = board.pieces[0].neighbors.find((neighbor) => neighbor.piece === 7);
        expect(rightLoop?.offset.x).toBeCloseTo(180);
        expect(rightLoop?.offset.y).toBeCloseTo(0);
        expect(rightLoop?.flip).toBeUndefined();
        expect(leftLoop?.offset.x).toBeCloseTo(-180);
        expect(leftLoop?.offset.y).toBeCloseTo(0);
        expect(leftLoop?.flip).toBeUndefined();

        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('maps task-example mobius pairs and loop neighbors', () => {
        const board = generateJigsawBoard({
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            grid: {cols: 2, rows: 2},
            imageSize: {width: 200, height: 200},
        });
        expect(board.pieces).toHaveLength(8);
        expect(board.grid).toEqual({cols: 2, rows: 4});
        expect(board.mobiusPairs).toMatchObject({
            '0': 5,
            '1': 4,
            '2': 7,
            '3': 6,
            '4': 1,
            '5': 0,
            '6': 3,
            '7': 2,
        });
        expect(board.pieces[0].neighbors.some((neighbor) => neighbor.piece === 6)).toBe(true);
        expect(board.pieces[1].neighbors.some((neighbor) => neighbor.piece === 7)).toBe(true);
    });

    it('generates tabbed rectangular mobius geometry with paired pieces', () => {
        const board = generateJigsawBoard(12, {surface: 'mobius', mobiusOrientation: 'vertical', tabs: true, seed: 'mobius-tabs'});
        expect(board.mobiusPairs?.['0']).toBe(15);
        expect(board.pieces.some((piece) => hasCurvedSegment(piece.mask))).toBe(true);
        expectMirroredMobiusPairMasks(board);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('generates tabbed rectangular board geometry', () => {
        const board = generateJigsawBoard(30, {tabs: true, seed: 'tabs'});
        expect(board.pieces).toHaveLength(30);
        expect(board.pieces.some((piece) => hasCurvedSegment(piece.mask))).toBe(true);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('generates full hat monotile geometry around the image bounds', () => {
        const board = generateJigsawBoard(30, {type: 'hat', seed: 'hat'});
        expect(board.backgroundColor).toBe('#000000');
        expect(board.pieceCount).toBe(board.pieces.length);
        expect(board.pieceCount).toBeGreaterThanOrEqual(20);
        expect(board.pieceCount).toBeLessThanOrEqual(45);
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

    it('generates tabbed hat monotile geometry', () => {
        const board = generateJigsawBoard(30, {type: 'hat', tabs: true, seed: 'hat-tabs'});
        expect(board.backgroundColor).toBe('#000000');
        expect(board.pieces.some((piece) => hasCurvedSegment(piece.mask))).toBe(true);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('uses a seed for reproducible hat monotile crop and tabs', () => {
        const a = generateJigsawBoard(30, {type: 'hat', tabs: true, seed: 1234});
        const b = generateJigsawBoard(30, {type: 'hat', tabs: true, seed: 1234});
        const c = generateJigsawBoard(30, {type: 'hat', tabs: true, seed: 5678});
        expect(a).toEqual(b);
        expect(a.pieces.map((piece) => piece.center)).not.toEqual(c.pieces.map((piece) => piece.center));
    });

    it('rejects hat monotile boards on non-plane surfaces', () => {
        expect(() => generateJigsawBoard(30, {type: 'hat', surface: 'torus'})).toThrow(
            'Hat monotile jigsaw boards only support the plane surface.',
        );
        expect(() => generateJigsawBoard(30, {type: 'hat', surface: 'mobius'})).toThrow(
            'Hat monotile jigsaw boards only support the plane surface.',
        );
    });

    it('generates full hex tile geometry around the image bounds', () => {
        const board = generateJigsawBoard(30, {type: 'hex', seed: 'hex'});
        expect(board.backgroundColor).toBe('#000000');
        expect(board.pieceCount).toBe(board.pieces.length);
        expect(board.pieceCount).toBeGreaterThanOrEqual(23);
        expect(board.pieceCount).toBeLessThanOrEqual(41);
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

    it('generates tabbed hex tile geometry', () => {
        const board = generateJigsawBoard(30, {type: 'hex', tabs: true, seed: 'hex-tabs'});
        expect(board.backgroundColor).toBe('#000000');
        expect(board.pieces.some((piece) => hasCurvedSegment(piece.mask))).toBe(true);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('uses a seed for reproducible hex tile offsets and tabs', () => {
        const a = generateJigsawBoard(30, {type: 'hex', tabs: true, seed: 1234});
        const b = generateJigsawBoard(30, {type: 'hex', tabs: true, seed: 1234});
        const c = generateJigsawBoard(30, {type: 'hex', tabs: true, seed: 5678});
        expect(a).toEqual(b);
        expect(a.pieces.map((piece) => piece.center)).not.toEqual(c.pieces.map((piece) => piece.center));
    });

    it('rejects hex tile boards on non-plane surfaces', () => {
        expect(() => generateJigsawBoard(30, {type: 'hex', surface: 'torus'})).toThrow(
            'Hex jigsaw boards only support the plane surface.',
        );
        expect(() => generateJigsawBoard(30, {type: 'hex', surface: 'mobius'})).toThrow(
            'Hex jigsaw boards only support the plane surface.',
        );
    });

    it('generates concrete Voronoi board geometry', () => {
        const board = generateJigsawBoard(30, {type: 'voronoi', seed: 'voronoi'});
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
        const board = generateJigsawBoard(30, {
            type: 'voronoi',
            surface: 'torus',
            seed: 'periodic-voronoi',
        });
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
        const board = generateJigsawBoard(30, {
            type: 'voronoi',
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            seed: 'mobius-voronoi',
        });
        expect(board.surface).toBe('mobius');
        expect(board.imageSize).toEqual({width: board.surfaceSize.width, height: board.surfaceSize.height * 2});
        expect(board.pieceCount).toBe(60);
        expect(board.pieces).toHaveLength(60);
        expect(totalMaskArea(board)).toBeCloseTo(board.imageSize.width * board.imageSize.height, -4);
        expect(board.mobiusPairs?.['0']).toBe(35);
        expect(board.mobiusPairs?.['35']).toBe(0);
        expectMirroredMobiusPairMasks(board);
        board.pieces.forEach((piece, index) => {
            expectFinitePieceGeometry(piece);
            expect(maskFitsBounds(piece)).toBe(true);
            expect(piece.neighbors.length).toBeGreaterThanOrEqual(2);
            expectReciprocalNeighbors(board, index);
        });
    });

    it('generates paired horizontal Voronoi mobius board geometry', () => {
        const board = generateJigsawBoard(30, {
            type: 'voronoi',
            surface: 'mobius',
            mobiusOrientation: 'horizontal',
            seed: 'horizontal-mobius-voronoi',
        });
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
        const board = generateJigsawBoard(30, {
            type: 'voronoi',
            surface: 'mobius',
            mobiusOrientation: 'vertical',
            tabs: true,
            seed: 'mobius-voronoi-tabs',
        });
        expect(board.surface).toBe('mobius');
        expect(board.pieceCount).toBe(60);
        expect(board.pieces).toHaveLength(60);
        expect(board.mobiusPairs?.['0']).toBe(35);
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
        const a = generateJigsawBoard(30, {type: 'voronoi', tabs: true, seed: 1234});
        const b = generateJigsawBoard(30, {type: 'voronoi', tabs: true, seed: 1234});
        const c = generateJigsawBoard(30, {type: 'voronoi', tabs: true, seed: 5678});

        expect(a).toEqual(b);
        expect(a.pieces.map((piece) => piece.center)).not.toEqual(c.pieces.map((piece) => piece.center));
    });

    it('validates preset piece counts', () => {
        expect(isJigsawPieceCount(12)).toBe(true);
        expect(isJigsawPieceCount(1000)).toBe(true);
        expect(isJigsawPieceCount(24)).toBe(false);
    });
});

describe('jigsaw SVG serialization', () => {
    it('serializes a piece mask to an SVG path', () => {
        const board = generateJigsawBoard(12);
        expect(svgPathForMask(board.pieces[0].mask, board.pieces[0].center)).toBe(
            'M 180 0 L 180 180 L 0 180 L 0 0 Z',
        );
    });

    it('serializes a board outline SVG with optional bounds', () => {
        const board = generateJigsawBoard(12, {tabs: true, seed: 'svg'});
        const svg = jigsawBoardToSvg(board, {
            title: 'SVG test',
            stroke: '#123456',
            strokeWidth: 1.5,
            showBounds: true,
        });
        expect(svg).toContain('<svg');
        expect(svg).toContain('SVG test outlines');
        expect(svg).toContain('data-piece="0"');
        expect(svg).toContain('stroke="#123456"');
        expect(svg).toContain('<rect');
    });

    it('serializes full hat boundary pieces with an expanded SVG viewBox', () => {
        const board = generateJigsawBoard(30, {type: 'hat', seed: 'hat-svg'});
        const svg = jigsawBoardToSvg(board, {title: 'Hat SVG test'});
        const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1]?.split(' ').map(Number);
        expect(viewBox).toHaveLength(4);
        expect(viewBox?.[0]).toBeLessThanOrEqual(0);
        expect(viewBox?.[1]).toBeLessThanOrEqual(0);
        expect((viewBox?.[2] ?? 0) + (viewBox?.[0] ?? 0)).toBeGreaterThanOrEqual(board.imageSize.width);
        expect((viewBox?.[3] ?? 0) + (viewBox?.[1] ?? 0)).toBeGreaterThanOrEqual(board.imageSize.height);
        expect(svg).toContain(`data-piece="${board.pieceCount - 1}"`);
    });

    it('serializes full hex boundary pieces with an expanded SVG viewBox', () => {
        const board = generateJigsawBoard(30, {type: 'hex', seed: 'hex-svg'});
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
        const board = generateJigsawBoard(12, {surface: 'mobius', mobiusOrientation: 'vertical'});
        const svg = jigsawBoardToSvg(board, {title: 'Mobius SVG test'});

        expect(board.surfaceSize).toEqual({width: 720, height: 540});
        expect(board.imageSize).toEqual({width: 720, height: 1080});
        expect(svg).toContain('viewBox="0 0 720 1080"');
        expect(svg).toContain('width="720" height="1080"');
        expect(svg).toContain('data-piece="23"');
    });
});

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
    | {type: 'Line'; from: {x: number; y: number}; to: {x: number; y: number}}
    | {
          type: 'Cubic';
          from: {x: number; y: number};
          control1: {x: number; y: number};
          control2: {x: number; y: number};
          to: {x: number; y: number};
      }
    | {type: 'Quadratic'; from: {x: number; y: number}; control: {x: number; y: number}; to: {x: number; y: number}};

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

function expectFinitePieceGeometry(piece: JigsawPiece) {
    expect(Number.isFinite(piece.center.x)).toBe(true);
    expect(Number.isFinite(piece.center.y)).toBe(true);
    expect(piece.bounds.width).toBeGreaterThan(0);
    expect(piece.bounds.height).toBeGreaterThan(0);
}

function hasCurvedSegment(mask: PathSegment[]) {
    return mask.some((segment) => segment.type === 'Cubic' || segment.type === 'Quadratic');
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
