#!/usr/bin/env bun
import {writeFileSync} from 'node:fs';
import {generateJigsawBoard, jigsawBoardToSvg, type JigsawBoardOptions} from './index.js';

type SvgOptions = JigsawBoardOptions & {
    stroke?: string;
    strokeWidth?: number;
    showBounds?: boolean;
};

const usage = `Usage:
  jigsaw-board-svg '<options-json>' [output.svg]

Examples:
  jigsaw-board-svg '{"type":"voronoi","fundamentalShape":"square","surface":"plane","mobiusOrientation":null,"shapesAcross":6,"jitterRatio":0.2,"dropAreaRatio":0,"tabs":true,"tabOffset":0.5,"suppressTabsBelowEdgeLengthRatio":0.2,"seed":"inspect","imageSize":{"width":720,"height":540},"margin":{"width":0,"color":"#000000"}}' > /tmp/jigsaw.svg
  jigsaw-board-svg '{"type":"monotile","shapesAcross":5,"monotileOrigin":{"x":0.5,"y":0.5},"clipToBoard":true,"dropAreaRatio":0,"tabs":true,"tabOffset":0.5,"suppressTabsBelowEdgeLengthRatio":0.08,"seed":"hat","imageSize":{"width":720,"height":540},"margin":{"width":0,"color":"#000000"}}' /tmp/monotile.svg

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

    try {
        const options = parseOptions(json);
        const board = generateJigsawBoard(options);
        const svg = jigsawBoardToSvg(board, {
            stroke: typeof options.stroke === 'string' ? options.stroke : '#111827',
            strokeWidth:
                typeof options.strokeWidth === 'number' &&
                Number.isFinite(options.strokeWidth) &&
                options.strokeWidth > 0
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
    } catch (error) {
        process.stderr.write(
            `${error instanceof Error ? error.message : 'Could not generate jigsaw SVG.'}\n`,
        );
        process.exit(1);
    }
}

function parseOptions(json: string): SvgOptions {
    const parsed = JSON.parse(json) as unknown;
    if (!isRecord(parsed)) throw new Error('Options JSON must decode to an object.');
    assertSvgOptions(parsed);
    return parsed as SvgOptions;
}

function assertSvgOptions(input: Record<string, unknown>): asserts input is SvgOptions {
    if (input.stroke !== undefined && typeof input.stroke !== 'string') {
        throw new Error('Options field "stroke" must be a string when provided.');
    }
    if (input.strokeWidth !== undefined && !isPositiveNumber(input.strokeWidth)) {
        throw new Error('Options field "strokeWidth" must be a positive number when provided.');
    }
    if (input.showBounds !== undefined && typeof input.showBounds !== 'boolean') {
        throw new Error('Options field "showBounds" must be a boolean when provided.');
    }
    assertJigsawBoardOptions(input);
}

function assertJigsawBoardOptions(
    input: Record<string, unknown>,
): asserts input is JigsawBoardOptions {
    assertBaseOptions(input);
    if (input.type === 'tessellated') {
        if (!isTessellatedShape(input.tileShape)) {
            throw new Error(
                'Tessellated options require "tileShape" of "hex", "square", or "rhombus".',
            );
        }
        if (!isCoord(input.initialPosition)) {
            throw new Error(
                'Tessellated options require "initialPosition" with numeric x and y fields.',
            );
        }
        assertFiniteNumber(input.rotationDegrees, 'rotationDegrees');
        assertFiniteNumber(input.rhombusAngleDegrees, 'rhombusAngleDegrees');
        if (!isTessellationPaths(input.paths)) {
            throw new Error(
                'Tessellated options require paths with non-empty red and optional blue path data.',
            );
        }
        if (!isTessellationPreset(input.preset)) {
            throw new Error('Tessellated options require a valid "preset".');
        }
        return;
    }
    assertTabbedOptions(input);
    if (input.type === 'monotile') {
        if (!isCoord(input.monotileOrigin)) {
            throw new Error(
                'Monotile options require "monotileOrigin" with numeric x and y fields.',
            );
        }
        if (typeof input.clipToBoard !== 'boolean') {
            throw new Error('Monotile options require boolean "clipToBoard".');
        }
        return;
    }
    if (input.type !== 'voronoi') {
        throw new Error('Options field "type" must be "voronoi", "monotile", or "tessellated".');
    }
    if (!isVoronoiFundamentalShape(input.fundamentalShape)) {
        throw new Error(
            'Voronoi options require "fundamentalShape" of "square", "hex", or "triangle".',
        );
    }
    if (input.shapesDown !== undefined) assertFiniteNumber(input.shapesDown, 'shapesDown');
    assertFiniteNumber(input.jitterRatio, 'jitterRatio');
    assertFiniteNumber(input.dropAreaRatio, 'dropAreaRatio');
    assertFiniteNumber(input.suppressTabsBelowEdgeLengthRatio, 'suppressTabsBelowEdgeLengthRatio');
    if (input.surface === 'plane' || input.surface === 'torus') {
        if (input.mobiusOrientation !== null) {
            throw new Error('Plane and torus Voronoi options require "mobiusOrientation": null.');
        }
        return;
    }
    if (input.surface === 'mobius') {
        if (!isMobiusOrientation(input.mobiusOrientation)) {
            throw new Error(
                'Mobius Voronoi options require "mobiusOrientation" of "vertical" or "horizontal".',
            );
        }
        return;
    }
    throw new Error('Voronoi options require "surface" of "plane", "torus", or "mobius".');
}

function assertBaseOptions(input: Record<string, unknown>) {
    if (input.type !== 'voronoi' && input.type !== 'monotile' && input.type !== 'tessellated') {
        throw new Error('Options field "type" must be "voronoi", "monotile", or "tessellated".');
    }
    if (typeof input.seed !== 'string' && typeof input.seed !== 'number') {
        throw new Error('Options require "seed" as a string or number.');
    }
    if (!isImageSize(input.imageSize)) {
        throw new Error('Options require "imageSize" with positive numeric width and height.');
    }
    if (!isMargin(input.margin)) {
        throw new Error('Options require "margin" with numeric width and hex color.');
    }
    assertFiniteNumber(input.shapesAcross, 'shapesAcross');
}

function assertTabbedOptions(input: Record<string, unknown>) {
    if (typeof input.tabs !== 'boolean') throw new Error('Options require boolean field "tabs".');
    if (input.tabOffset !== undefined) {
        assertFiniteNumber(input.tabOffset, 'tabOffset');
        if (input.tabOffset < 0 || input.tabOffset > 1) {
            throw new Error('Options field "tabOffset" must be between 0 and 1.');
        }
    }
}

function titleForBoard(pieceCount: number, options: SvgOptions) {
    const tabs = options.type !== 'tessellated' && options.tabs ? 'tabbed ' : '';
    const surface =
        options.type === 'voronoi' && options.surface !== 'plane' ? `${options.surface} ` : '';
    const shape =
        options.type === 'voronoi'
            ? `${options.fundamentalShape} Voronoi `
            : options.type === 'tessellated'
              ? `Tessellated ${options.tileShape} `
              : 'Monotile ';
    return `${pieceCount} piece ${tabs}${surface}${shape}jigsaw puzzle`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isImageSize(value: unknown): value is {width: number; height: number} {
    return isRecord(value) && isPositiveNumber(value.width) && isPositiveNumber(value.height);
}

function isMargin(value: unknown): value is {width: number; color: string} {
    return (
        isRecord(value) &&
        typeof value.width === 'number' &&
        Number.isFinite(value.width) &&
        value.width >= 0 &&
        typeof value.color === 'string' &&
        /^#[0-9a-f]{6}$/i.test(value.color)
    );
}

function isCoord(value: unknown): value is {x: number; y: number} {
    return (
        isRecord(value) &&
        typeof value.x === 'number' &&
        Number.isFinite(value.x) &&
        typeof value.y === 'number' &&
        Number.isFinite(value.y)
    );
}

function isVoronoiFundamentalShape(value: unknown) {
    return value === 'square' || value === 'hex' || value === 'triangle';
}

function isTessellatedShape(value: unknown) {
    return value === 'hex' || value === 'square' || value === 'rhombus';
}

function isTessellationPaths(value: unknown) {
    return (
        isRecord(value) &&
        typeof value.red === 'string' &&
        value.red.trim().length > 0 &&
        (value.blue === undefined ||
            (typeof value.blue === 'string' && value.blue.trim().length > 0))
    );
}

function isTessellationPreset(value: unknown) {
    return (
        value === 'beetles' || value === 'snowflakes' || value === 'leaves' || value === 'custom'
    );
}

function isMobiusOrientation(value: unknown) {
    return value === 'vertical' || value === 'horizontal';
}

function isPositiveNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function assertFiniteNumber(value: unknown, field: string): asserts value is number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`Options require numeric field "${field}".`);
    }
}

main();
