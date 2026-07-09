import {setBlockMeta} from '../blockCommands.js';
import type {RichBlockMeta} from '../blockMeta.js';
import type {BlockEditorCommand, BlockEditorCommandSpec, BlockEditorPlugin, BlockEditorToolbarItemSpec} from './types.js';
import {
    blockClipboardHooks,
    groupedBlockRenderer,
    simpleRichBlockTypeSpec,
    simpleBlockClipboardHook,
} from './blockPluginUtils.js';
import {calloutOptionPanel} from './calloutOptionPanel.js';
import {blockSlashCommand, toolbarItem, withOrder} from './legacyRichTextUi.js';
import {bundledPluginStyle} from './pluginStyles.js';

export const calloutBlockTypeSpec = simpleRichBlockTypeSpec('callout', (meta) =>
    meta.kind === 'info' || meta.kind === 'warning' || meta.kind === 'error',
);

export const calloutToolbarItems: readonly BlockEditorToolbarItemSpec[] = withOrder([
    toolbarItem('block-type:callout-info', 'Block type', 'Info callout'),
    toolbarItem('block-type:callout-warning', 'Block type', 'Warning callout'),
    toolbarItem('block-type:callout-error', 'Block type', 'Error callout'),
]);

type CalloutKind = Extract<RichBlockMeta, {type: 'callout'}>['kind'];

type CalloutSetKindPayload = {
    blockId: string;
    kind: CalloutKind;
};

const isCalloutKind = (value: unknown): value is CalloutKind =>
    value === 'info' || value === 'warning' || value === 'error';

const calloutSetKindCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'callout:set-kind', CalloutSetKindPayload>
> = {
    id: 'callout:set-kind',
    handle: (command, context) => {
        const block = context.state.state.blocks[command.payload.blockId];
        if (!block || block.meta.type !== 'callout' || !isCalloutKind(command.payload.kind)) {
            return {state: context.state, ops: [], selection: context.selection};
        }
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...block.meta,
            kind: command.payload.kind,
            ts: context.clock.nextTs(),
        });
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

export const calloutsPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'callouts',
    blockTypes: [calloutBlockTypeSpec],
    toolbarItems: calloutToolbarItems,
    slashCommands: withOrder([
        blockSlashCommand('callout-info', 'Info callout', ['info']),
        blockSlashCommand('callout-warning', 'Warning callout', ['warning']),
        blockSlashCommand('callout-error', 'Error callout', ['error']),
    ]),
    commands: [calloutSetKindCommand],
    blockRenderers: [
        groupedBlockRenderer('render:callout', 'callout', (node) => {
            const meta = node.block.block.meta;
            return [
                'groupedSubtree',
                'calloutGroup',
                meta.type === 'callout' ? `callout${capitalize(meta.kind)}` : '',
            ]
                .filter(Boolean)
                .join(' ');
        }),
    ],
    optionPanels: [calloutOptionPanel],
    clipboard: [blockClipboardHooks('clipboard:callouts', [simpleBlockClipboardHook('callout')])],
    styles: [bundledPluginStyle('callouts', 'callouts.css', 90)],
};

const capitalize = (value: string): string => (value ? value[0].toUpperCase() + value.slice(1) : value);
