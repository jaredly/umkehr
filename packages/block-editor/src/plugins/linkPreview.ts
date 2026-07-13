import {createElement} from 'react';

import {setPreviewBlockData} from '../blockCommands.js';
import type {RichBlockMeta} from '../blockMeta.js';
import type {LinkPreviewBlockMeta, PreviewMetadata} from './linkPreviewMeta.js';
import {isPreviewMetadata} from './linkPreviewMeta.js';
import {PreviewBlockCard} from '../mediaBlocks.js';
import type {BlockEditorCommand, BlockEditorCommandSpec, BlockEditorPlugin, BlockEditorToolbarItemSpec} from './types.js';
import {
    blockClipboardHooks,
    simpleRichBlockTypeSpec,
    simpleBlockClipboardHook,
} from './blockPluginUtils.js';
import {blockSlashCommand, toolbarItem, withOrder} from './blockTypeMenu.js';
import {bundledPluginStyle} from './pluginStyles.js';

export {
    fetchPreviewMetadata,
    normalizePreviewUrl,
    parsePreviewMetadataHtml,
    previewAssetUrl,
    previewDomain,
    previewFetchUrl,
} from '../previewMetadata.js';
export type {
    PreviewMetadataResult,
    PreviewUrlInvalidReason,
    PreviewUrlValidation,
} from '../previewMetadata.js';
export {PreviewBlockCard} from '../mediaBlocks.js';
export {isPreviewMetadata} from './linkPreviewMeta.js';
export type {LinkPreviewBlockMeta, PreviewMetadata} from './linkPreviewMeta.js';

export const linkPreviewBlockTypeSpec = simpleRichBlockTypeSpec<LinkPreviewBlockMeta>(
    'preview',
    (meta) => typeof meta.url === 'string' && (meta.preview === null || isPreviewMetadata(meta.preview)),
);

export const linkPreviewToolbarItems: readonly BlockEditorToolbarItemSpec[] = withOrder([
    toolbarItem('block-type:preview', 'Block type', 'Preview'),
]);

const linkPreviewBlockRenderer = {
    id: 'render:preview',
    blockType: 'preview',
    render(node, context) {
        const meta = node.block.block.meta;
        if (meta.type !== 'preview') return null;
        return createElement(PreviewBlockCard, {
            meta,
            subtitle: context.blocks.renderEditableBlock(node),
            onSetUrl: (url) => context.previews.setUrl(node.id, url),
            onSetMetadata: (url, metadata) => context.previews.setMetadata(node.id, url, metadata),
        });
    },
} satisfies NonNullable<BlockEditorPlugin<RichBlockMeta>['blockRenderers']>[number];

type PreviewSetUrlPayload = {
    blockId: string;
    url: string;
};

type PreviewSetMetadataPayload = {
    blockId: string;
    url: string;
    metadata: PreviewMetadata | null;
};

const previewSetUrlCommand: BlockEditorCommandSpec<RichBlockMeta, BlockEditorCommand<'preview:set-url', PreviewSetUrlPayload>> = {
    id: 'preview:set-url',
    handle: (command, context) => {
        const block = context.state.state.blocks[command.payload.blockId];
        if (!block || block.meta.type !== 'preview') {
            return {state: context.state, ops: [], selection: context.selection};
        }
        const result = setPreviewBlockData(
            context.state,
            command.payload.blockId,
            command.payload.url,
            null,
            {actor: context.clock.actor, nextTs: context.clock.nextTs},
        );
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const previewSetMetadataCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'preview:set-metadata', PreviewSetMetadataPayload>
> = {
    id: 'preview:set-metadata',
    handle: (command, context) => {
        const block = context.state.state.blocks[command.payload.blockId];
        if (
            !block ||
            block.meta.type !== 'preview' ||
            block.meta.url !== command.payload.url
        ) {
            return {state: context.state, ops: [], selection: context.selection};
        }
        const result = setPreviewBlockData(
            context.state,
            command.payload.blockId,
            command.payload.url,
            command.payload.metadata,
            {actor: context.clock.actor, nextTs: context.clock.nextTs},
        );
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

export const linkPreviewPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'link-preview',
    blockTypes: [linkPreviewBlockTypeSpec],
    toolbarItems: linkPreviewToolbarItems,
    slashCommands: withOrder([blockSlashCommand('preview', 'Preview', ['link', 'card', 'url'])]),
    commands: [previewSetUrlCommand, previewSetMetadataCommand],
    blockRenderers: [linkPreviewBlockRenderer],
    clipboard: [
        blockClipboardHooks('clipboard:preview', [
            simpleBlockClipboardHook('preview', {
                renderHtml({fragment, innerHtml, attributes, escapeHtml, escapeAttribute}) {
                    if (fragment.meta.type !== 'preview') return null;
                    const title = fragment.meta.preview?.title || fragment.meta.url;
                    const link = `<a href="${escapeAttribute(fragment.meta.url)}">${escapeHtml(title)}</a>`;
                    const body = innerHtml ? `${link}<br>${innerHtml}` : link;
                    return `<p${attributes} data-umkehr-preview-url="${escapeAttribute(fragment.meta.url)}">${body}</p>`;
                },
            }),
        ]),
    ],
    styles: [bundledPluginStyle('link-preview', 'linkPreview.css', 130)],
};
