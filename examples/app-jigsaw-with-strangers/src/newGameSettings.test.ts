import {describe, expect, it} from 'vitest';
import {generateJigsawBoard} from '@umkehr/react-jigsaw-app';
import {
    jigsawStrangersPuzzleSizeTargets,
    simplifiedJigsawBoardOptions,
    stockJigsawImageSize,
    type JigsawStrangersPuzzleSize,
} from './newGameSettings';

describe('jigsaw strangers new game settings', () => {
    it.each([
        ['small', 0],
        ['medium', 0],
        ['large', 10],
        ['huge', 10],
    ] satisfies Array<[JigsawStrangersPuzzleSize, number]>)(
        'chooses stock settings close to the %s target',
        (size, tolerance) => {
            const options = simplifiedJigsawBoardOptions({
                imageSize: stockJigsawImageSize(),
                size,
                tileShape: 'irregular',
                seed: 'stock-target',
            });
            const board = generateJigsawBoard(options);

            expect(
                Math.abs(board.pieceCount - jigsawStrangersPuzzleSizeTargets[size]),
            ).toBeLessThanOrEqual(tolerance);
        },
    );

    it('bases the size search on the actual image dimensions', () => {
        const stockOptions = simplifiedJigsawBoardOptions({
            imageSize: stockJigsawImageSize(),
            size: 'medium',
            tileShape: 'irregular',
            seed: 'stock',
        });
        const squareOptions = simplifiedJigsawBoardOptions({
            imageSize: {width: 1000, height: 1000},
            size: 'medium',
            tileShape: 'irregular',
            seed: 'square',
        });

        expect(squareOptions.shapesAcross).not.toBe(stockOptions.shapesAcross);
        expect(generateJigsawBoard(squareOptions).pieceCount).toBe(80);
    });

    it('maps tile shape to jitter while keeping tabs enabled', () => {
        const square = simplifiedJigsawBoardOptions({
            imageSize: stockJigsawImageSize(),
            size: 'small',
            tileShape: 'square',
            seed: 'square',
        });
        const irregular = simplifiedJigsawBoardOptions({
            imageSize: stockJigsawImageSize(),
            size: 'small',
            tileShape: 'irregular',
            seed: 'irregular',
        });

        expect(square).toMatchObject({type: 'voronoi', jitterRatio: 0, tabs: true});
        expect(irregular).toMatchObject({type: 'voronoi', jitterRatio: 0.5, tabs: true});
    });

    it.each([
        ['small', 2],
        ['medium', 3],
        ['large', 5],
        ['huge', 10],
    ] satisfies Array<[JigsawStrangersPuzzleSize, number]>)(
        'creates a beetles tessellation close to the %s target',
        (size, tolerance) => {
            const options = simplifiedJigsawBoardOptions({
                imageSize: stockJigsawImageSize(),
                size,
                tileShape: 'beetles',
                seed: 'beetles-target',
            });

            expect(options).toMatchObject({
                type: 'tessellated',
                tileShape: 'hex',
                preset: 'beetles',
                seed: 'beetles-target',
            });
            expect(
                Math.abs(
                    generateJigsawBoard(options).pieceCount -
                        jigsawStrangersPuzzleSizeTargets[size],
                ),
            ).toBeLessThanOrEqual(tolerance);
        },
    );
});
