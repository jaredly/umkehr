import {createElement} from 'react';

import type {ImageAttachment} from '../attachments.js';
import {setBlockMeta} from '../blockCommands.js';
import type {ImagePresentationSize, RichBlockMeta} from '../blockMeta.js';
import {ImagePreview} from '../mediaBlocks.js';
import {insertImageBlockEverywhere} from '../multiSelectionCommands.js';
import {primarySelection, resolveSelectionSet, type RetainedSelectionSet} from '../selectionSet.js';
import type {BlockEditorCommand, BlockEditorCommandSpec, BlockEditorPlugin, BlockEditorToolbarItemSpec} from './types.js';
import {declarationOptionPanel, isImagePresentationSize, simpleRichBlockTypeSpec} from './blockPluginUtils.js';
import {bundledPluginStyle} from './pluginStyles.js';

type ImageSetSizePayload = {
    blockId: string;
    size: ImagePresentationSize;
};

type ImageInsertUploadedPayload = {
    attachmentId: string;
    size: ImagePresentationSize;
    selection: RetainedSelectionSet;
};

export const imageBlockTypeSpec = simpleRichBlockTypeSpec(
    'image',
    (meta) => typeof meta.attachmentId === 'string' && isImagePresentationSize(meta.size),
);

export const imageToolbarItems: readonly BlockEditorToolbarItemSpec[] = [
    {id: 'image:upload', group: 'Inline marks', label: 'Image', commandId: 'image:upload', order: 6},
];

const imageBlockRenderer = {
    id: 'render:image',
    blockType: 'image',
    render(node, context) {
        const meta = node.block.block.meta;
        if (meta.type !== 'image') return null;
        const caption = context.blocks.renderEditableBlock(node);
        return createElement(
            'figure',
            {className: `imageBlock imageSize-${meta.size}`},
            createElement(ImagePreview, {
                attachment: context.attachments.get(meta.attachmentId) as ImageAttachment | null,
                attachmentId: meta.attachmentId,
            }),
            createElement('figcaption', null, caption),
        );
    },
} satisfies NonNullable<BlockEditorPlugin<RichBlockMeta>['blockRenderers']>[number];

const imageUploadCommand: BlockEditorCommandSpec<RichBlockMeta, BlockEditorCommand<'image:upload', undefined>> = {
    id: 'image:upload',
    handle: (_command, context) => ({
        state: context.state,
        ops: [],
        selection: context.selection,
        effects: [{type: 'request-image-upload', selection: context.selection}],
    }),
};

const imageInsertUploadedCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'image:insert-uploaded', ImageInsertUploadedPayload>
> = {
    id: 'image:insert-uploaded',
    handle: (command, context) => {
        const result = insertImageBlockEverywhere(
            context.state,
            command.payload.selection,
            command.payload.attachmentId,
            command.payload.size,
            {actor: context.clock.actor, nextTs: context.clock.nextTs},
        );
        return {
            ...result,
            effects: [
                {
                    type: 'restore-selection',
                    selection: primarySelection(resolveSelectionSet(result.state, result.selection)),
                },
            ],
        };
    },
};

const imageSetSizeCommand: BlockEditorCommandSpec<RichBlockMeta, BlockEditorCommand<'image:set-size', ImageSetSizePayload>> = {
    id: 'image:set-size',
    handle: (command, context) => {
        const block = context.state.state.blocks[command.payload.blockId];
        if (!block || block.meta.type !== 'image') {
            return {state: context.state, ops: [], selection: context.selection};
        }
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...block.meta,
            size: command.payload.size,
            ts: context.clock.nextTs(),
        });
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

export const imagesPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'images',
    blockTypes: [imageBlockTypeSpec],
    toolbarItems: imageToolbarItems,
    commands: [
        imageUploadCommand,
        imageInsertUploadedCommand,
        imageSetSizeCommand,
    ],
    blockRenderers: [imageBlockRenderer],
    optionPanels: [declarationOptionPanel('options:image', 'image')],
    clipboard: [{id: 'clipboard:image'}],
    styles: [bundledPluginStyle('images', 'images.css', 120)],
};
