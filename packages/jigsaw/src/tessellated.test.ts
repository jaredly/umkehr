import {describe, expect, it} from 'vitest';
import {generateJigsawBoard} from './generate.js';
import type {JigsawTessellatedBoardOptions, JigsawTessellatedShape} from './types.js';

describe('tessellated jigsaw generation', () => {
    it.each(['hex', 'square', 'rhombus'] as const)('is deterministic for %s tiles', (tileShape) => {
        const options = testOptions(tileShape);
        expect(generateJigsawBoard(options)).toEqual(generateJigsawBoard(options));
    });

    it('converts curved paths and preserves shared edge ids', () => {
        const board = generateJigsawBoard({
            ...testOptions('hex'),
            paths: {red: 'M 0 0 C .25 -.25 .75 -.25 1 0'},
        });
        const edgeOwners = new Map<string, number>();
        for (const piece of board.pieces) {
            expect(piece.mask.some((segment) => segment.type === 'Cubic')).toBe(true);
            for (const edgeId of new Set(piece.mask.flatMap((segment) => segment.edgeId ?? []))) {
                edgeOwners.set(edgeId, (edgeOwners.get(edgeId) ?? 0) + 1);
            }
        }
        expect([...edgeOwners.values()].some((owners) => owners === 2)).toBe(true);
    });

    it('uses the normalized lattice origin and rotates centers and neighbor offsets', () => {
        const centered = generateJigsawBoard(testOptions('square'));
        const shifted = generateJigsawBoard({
            ...testOptions('square'),
            initialPosition: {x: 0.25, y: 0.75},
            rotationDegrees: 90,
        });
        expect(shifted).not.toEqual(centered);
        expect(
            shifted.pieces.some(
                (piece) =>
                    Math.abs(piece.center.x - 180) < 1e-6 && Math.abs(piece.center.y - 405) < 1e-6,
            ),
        ).toBe(true);
        const neighbor = shifted.pieces.flatMap((piece) => piece.neighbors).find(Boolean);
        expect(neighbor).toBeTruthy();
        expect(Math.abs(neighbor!.offset.x)).toBeLessThan(1e-6);
        expect(Math.abs(neighbor!.offset.y)).toBeGreaterThan(1);
    });

    it('includes margin in the board and retains only intersecting complete pieces', () => {
        const board = generateJigsawBoard({
            ...testOptions('rhombus'),
            margin: {width: 20, color: '#123456'},
            rotationDegrees: 31,
        });
        expect(board.imageSize).toEqual({width: 760, height: 580});
        expect(board.backgroundColor).toBe('#123456');
        expect(board.pieces.some((piece) => extendsOutside(piece, board.imageSize))).toBe(true);
        for (const piece of board.pieces) expect(intersects(piece, board.imageSize)).toBe(true);
    });

    it('reindexes retained reciprocal neighbors after culling', () => {
        const board = generateJigsawBoard({
            ...testOptions('hex'),
            initialPosition: {x: 0, y: 0},
            rotationDegrees: 22,
        });
        for (const [pieceIndex, piece] of board.pieces.entries()) {
            for (const neighbor of piece.neighbors) {
                expect(neighbor.piece).toBeGreaterThanOrEqual(0);
                expect(neighbor.piece).toBeLessThan(board.pieceCount);
                expect(
                    board.pieces[neighbor.piece].neighbors.some(
                        (candidate) => candidate.piece === pieceIndex,
                    ),
                ).toBe(true);
            }
        }
    });

    it('reports source grids over the host resource budget', () => {
        expect(() =>
            generateJigsawBoard({
                ...testOptions('square'),
                imageSize: {width: 1, height: 4096},
                shapesAcross: 80,
            }),
        ).toThrow(/source cells; the limit is 4,096/);
    });
});

function testOptions(tileShape: JigsawTessellatedShape): JigsawTessellatedBoardOptions {
    return {
        type: 'tessellated',
        tileShape,
        imageSize: {width: 720, height: 540},
        shapesAcross: 10,
        initialPosition: {x: 0.5, y: 0.5},
        rotationDegrees: 0,
        rhombusAngleDegrees: 60,
        paths: {red: 'M 0 0 L 1 0'},
        preset: 'beetles',
        seed: 'tessellated-test',
        margin: {width: 0, color: '#000000'},
    };
}

function intersects(
    piece: {
        center: {x: number; y: number};
        bounds: {left: number; top: number; width: number; height: number};
    },
    size: {width: number; height: number},
) {
    const left = piece.center.x + piece.bounds.left;
    const top = piece.center.y + piece.bounds.top;
    return (
        left + piece.bounds.width >= 0 &&
        top + piece.bounds.height >= 0 &&
        left <= size.width &&
        top <= size.height
    );
}

function extendsOutside(
    piece: {
        center: {x: number; y: number};
        bounds: {left: number; top: number; width: number; height: number};
    },
    size: {width: number; height: number},
) {
    const left = piece.center.x + piece.bounds.left;
    const top = piece.center.y + piece.bounds.top;
    return (
        left < 0 ||
        top < 0 ||
        left + piece.bounds.width > size.width ||
        top + piece.bounds.height > size.height
    );
}
