import type {VirtualBlockParentConfig} from '../block-crdt/index.js';
import type {CachedState} from '../block-crdt/types.js';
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
