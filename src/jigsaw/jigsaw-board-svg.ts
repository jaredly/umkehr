#!/usr/bin/env bun
import {writeFileSync} from 'node:fs';
import {
    generateJigsawBoard,
    jigsawBoardToSvg,
    type JigsawBoardOptions,
} from './index.js';

type SvgOptions = JigsawBoardOptions & {
    stroke?: string;
    strokeWidth?: number;
    showBounds?: boolean;
};

const usage = `Usage:
  jigsaw-board-svg '<options-json>' [output.svg]

Examples:
  jigsaw-board-svg '{"type":"voronoi","fundamentalShape":"square","surface":"plane","mobiusOrientation":null,"shapesAcross":6,"jitterRatio":0.2,"dropAreaRatio":0,"tabs":true,"suppressTabsBelowEdgeLengthRatio":0.2,"seed":"inspect","imageSize":{"width":720,"height":540},"margin":{"width":0,"color":"#000000"}}' > /tmp/jigsaw.svg
  jigsaw-board-svg '{"type":"monotile","shapesAcross":5,"monotileOrigin":{"x":0.5,"y":0.5},"clipToBoard":true,"tabs":true,"seed":"hat","imageSize":{"width":720,"height":540},"margin":{"width":0,"color":"#000000"}}' /tmp/monotile.svg

The JSON is the required JigsawBoardOptions tagged union plus optional script fields:
  stroke: SVG stroke color (default "#111827")
  strokeWidth: SVG stroke width (default 1)
  showBounds: draw per-piece bounds in red (default false)
`;

function main() {
    const [json, outputPath] = process.argv.slice(2);
    if (!json || json === '--help' || json === '-h') {
        process.stdout.write(usage);
        process.exit(json ? 0 : 1);
    }

    const options = parseOptions(json);
    const board = generateJigsawBoard(options);
    const svg = jigsawBoardToSvg(board, {
        stroke: typeof options.stroke === 'string' ? options.stroke : '#111827',
        strokeWidth:
            typeof options.strokeWidth === 'number' && Number.isFinite(options.strokeWidth) && options.strokeWidth > 0
                ? options.strokeWidth
                : 1,
        showBounds: options.showBounds === true,
        title: titleForBoard(board.pieceCount, options),
    });

    if (outputPath) {
        writeFileSync(outputPath, svg);
    } else {
        process.stdout.write(svg);
    }
}

function parseOptions(json: string): SvgOptions {
    const parsed = JSON.parse(json) as unknown;
    if (!isRecord(parsed)) throw new Error('Options JSON must decode to an object.');
    return parsed as SvgOptions;
}

function titleForBoard(pieceCount: number, options: SvgOptions) {
    const tabs = options.tabs ? 'tabbed ' : '';
    const surface = options.type === 'voronoi' && options.surface !== 'plane' ? `${options.surface} ` : '';
    const shape =
        options.type === 'voronoi'
            ? `${options.fundamentalShape} Voronoi `
            : 'Monotile ';
    return `${pieceCount} piece ${tabs}${surface}${shape}jigsaw puzzle`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

main();
