import {describe, expect, it} from 'vitest';

import {DEFAULT_SLASH_COMMANDS, slashCommandsFromRegistry, slashCommandsFromSpecs} from '../slashCommands.js';
import {defaultBlockEditorPlugins} from '../defaultBlockEditorPlugins.js';
import {createBlockEditorRegistry} from './registry.js';
import {
    blockTypeMenuItemsFromToolbarSpecs,
} from './blockTypeMenu.js';
import {
    defaultBlockEditorSlashCommandSpecs,
    defaultBlockEditorToolbarItemSpecs,
    defaultBlockEditorUiPlugin,
    defaultBlockTypeMenuItems,
    defaultBlockTypeMenuItemsFromToolbarSpecs,
} from './defaultBlockEditorUi.js';
import type {RichBlockMeta} from '../blockMeta.js';

describe('default block editor UI plugin', () => {
    it('declares the default UI slash command subset', () => {
        expect(slashCommandsFromSpecs(defaultBlockEditorSlashCommandSpecs)).toEqual(
            DEFAULT_SLASH_COMMANDS.filter(
                (command) =>
                    command.commandId !== 'inline-embed:date' &&
                    ![
                        'block-type:heading1',
                        'block-type:heading2',
                        'block-type:heading3',
                        'block-type:unordered',
                        'block-type:ordered',
                        'block-type:todo',
                        'block-type:blockquote',
                        'block-type:code',
                        'block-type:mermaid',
                        'block-type:vega-lite',
                        'block-type:callout-info',
                        'block-type:callout-warning',
                        'block-type:callout-error',
                        'block-type:recipe-ingredient',
                        'block-type:table',
                        'block-type:columns',
                        'block-type:card-columns',
                        'block-type:slide-deck',
                        'block-type:slide',
                        'block-type:preview',
                    ].includes(command.commandId),
            ),
        );
    });

    it('preserves custom registry slash commands', () => {
        expect(
            slashCommandsFromSpecs([
                {
                    id: 'custom.insert',
                    label: 'Custom insert',
                    group: 'Custom',
                    keywords: ['bespoke'],
                    commandId: 'custom:insert',
                },
            ]),
        ).toEqual([
            {
                type: 'command',
                label: 'Custom insert',
                group: 'Custom',
                keywords: ['bespoke'],
                commandId: 'custom:insert',
            },
        ]);
    });

    it('exposes the full current slash command set through the legacy aggregate preset', () => {
        const registry = createBlockEditorRegistry(defaultBlockEditorPlugins);

        expect(slashCommandsFromRegistry(registry)).toEqual(DEFAULT_SLASH_COMMANDS);
    });

    it('declares block type toolbar menu items matching block slash command values', () => {
        const blockSlashValues = slashCommandsFromSpecs(defaultBlockEditorSlashCommandSpecs)
            .filter((command) => command.type === 'block')
            .map((command) => (command.type === 'block' ? command.value : null));
        const slashBackedMenuItems = defaultBlockTypeMenuItems
            .map((item) => item.value)
            .filter((value) => !value.startsWith('poll-'));

        expect(slashBackedMenuItems).toEqual(blockSlashValues);
    });

    it('declares toolbar item ids without duplicates', () => {
        const ids = defaultBlockEditorToolbarItemSpecs.map((item) => item.id);

        expect(new Set(ids).size).toBe(ids.length);
    });

    it('derives block type menu items from toolbar specs', () => {
        expect(defaultBlockTypeMenuItemsFromToolbarSpecs()).toEqual(defaultBlockTypeMenuItems);
    });

    it('ignores non-block-type toolbar specs when deriving menu items', () => {
        expect(
            blockTypeMenuItemsFromToolbarSpecs([
                {id: 'mark:bold', commandId: 'mark:bold', label: 'Bold'},
                {id: 'block-type:paragraph', commandId: 'block-type:paragraph', label: 'Paragraph'},
                {id: 'block-type:unknown', commandId: 'block-type:unknown', label: 'Unknown'},
            ]),
        ).toEqual([{value: 'paragraph', label: 'Paragraph'}]);
    });

    it('can be combined with existing default CRDT plugins without conflicts', async () => {
        const {defaultBlockEditorCrdtPlugins} = await import('../editorCrdtConfig');

        const registry = createBlockEditorRegistry<RichBlockMeta>([
            ...defaultBlockEditorCrdtPlugins,
            defaultBlockEditorUiPlugin,
        ]);

        expect(registry.plugins.map((plugin) => plugin.id)).toEqual([
            'annotations',
            'default-block-editor-ui',
            'polls',
            'table-selection',
            'table',
        ]);
    });
});
