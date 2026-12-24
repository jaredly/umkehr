import type {CSSProperties} from 'react';
import type {TimestampedBlockMeta} from '@umkehr/block-crdt';
import type {BlockEditorRenderedBlockNode} from './plugins/types.js';
import {
    blockLayoutDimsValue,
    blockZIndexValue,
    type BlockLayoutDims,
} from './blockStyle.js';

export type PositionedBlockEntry<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    node: BlockEditorRenderedBlockNode<Meta>;
    dims: BlockLayoutDims;
    zIndex: number | null;
    siblingIndex: number;
};

export const partitionPositionedChildren = <Meta extends TimestampedBlockMeta>(
    children: readonly BlockEditorRenderedBlockNode<Meta>[],
): {
    linear: BlockEditorRenderedBlockNode<Meta>[];
    positioned: PositionedBlockEntry<Meta>[];
} => {
    const linear: BlockEditorRenderedBlockNode<Meta>[] = [];
    const positioned: PositionedBlockEntry<Meta>[] = [];
    children.forEach((node, siblingIndex) => {
        const dims = blockLayoutDimsValue(node.block.block.style);
        if (!dims) {
            linear.push(node);
            return;
        }
        positioned.push({
            node,
            dims,
            zIndex: blockZIndexValue(node.block.block.style),
            siblingIndex,
        });
    });
    return {linear, positioned};
};

export const positionedBlockStyle = (
    entry: Pick<PositionedBlockEntry, 'dims' | 'zIndex' | 'siblingIndex'>,
): CSSProperties => {
    const {dims, zIndex, siblingIndex} = entry;
    return {
        left: clampedPosition(dims.left, dims.width),
        top: clampedPosition(dims.top, dims.height),
        ...(dims.width === undefined ? {} : {width: `${dims.width}px`}),
        ...(dims.height === undefined ? {} : {height: `${dims.height}px`}),
        zIndex: zIndex ?? siblingIndex + 1,
    };
};

const clampedPosition = (value: number, extent: number | undefined): string =>
    `clamp(0px, ${value}px, calc(100% - ${extent ?? 0}px))`;
