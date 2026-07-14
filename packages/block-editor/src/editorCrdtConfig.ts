import type {VirtualBlockParentConfig} from '@umkehr/block-crdt';
import type {CachedState} from '@umkehr/block-crdt';
import type {RichBlockMeta} from './blockMeta.js';
import {
    annotationsPlugin,
    createBlockEditorRegistry,
    pollsPlugin,
    tablePlugin,
    type BlockEditorPlugin,
    type BlockEditorRegistry,
} from './plugins/index.js';
import {tableSelectionPluginBundle} from './tableSelectionPlugin.js';

export const defaultBlockEditorCrdtPlugins: readonly BlockEditorPlugin<RichBlockMeta>[] = [
    annotationsPlugin,
    pollsPlugin,
    tableSelectionPluginBundle,
    tablePlugin,
];

export const defaultBlockEditorCrdtRegistry: BlockEditorRegistry<RichBlockMeta> =
    createBlockEditorRegistry(defaultBlockEditorCrdtPlugins);

export const blockEditorCrdtConfigFromRegistry = <Meta extends RichBlockMeta>(
    registry: BlockEditorRegistry<Meta>,
): VirtualBlockParentConfig<Meta> => registry.crdtConfig();

export const richTextVirtualParentsFromRegistry = (
    _state: CachedState<RichBlockMeta>,
    registry: BlockEditorRegistry<RichBlockMeta>,
): VirtualBlockParentConfig<RichBlockMeta> => registry.crdtConfig();

export const richTextCrdtConfig = (
    _state: CachedState<RichBlockMeta>,
    registry: BlockEditorRegistry<RichBlockMeta> = defaultBlockEditorCrdtRegistry,
): VirtualBlockParentConfig<RichBlockMeta> => ({
    ...registry.crdtConfig(),
});
