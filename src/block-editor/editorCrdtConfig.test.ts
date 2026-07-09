import {describe, expect, it} from 'vitest';

import {createBlockEditorRegistry} from './plugins/registry.js';
import {blockEditorDocumentCompatibilityIssues} from './plugins/compatibility.js';
import {
    blockEditorCrdtConfigFromRegistry,
    defaultBlockEditorCrdtPlugins,
    defaultBlockEditorCrdtRegistry,
    richTextCrdtConfig,
} from './editorCrdtConfig.js';
import type {CachedState} from '../block-crdt/types.js';
import type {RichBlockMeta} from './blockMeta.js';
import {annotationsPlugin} from './plugins/annotations.js';

const emptyState = (): CachedState<RichBlockMeta> => ({
    state: {
        chars: {},
        blocks: {},
        marks: {},
        splits: {},
        joins: {},
        maxSeenCount: 0,
    },
    cache: {
        blockChildren: {},
        charContents: {},
        joinSentinels: {},
        joinedBlocks: {},
    },
});

describe('richTextCrdtConfig', () => {
    it('is backed by the default block editor CRDT plugin registry', () => {
        const state = emptyState();
        const config = richTextCrdtConfig(state);

        expect(config.markBehavior).toEqual({annotation: 'stacking'});
        expect(config.virtualParents?.({
            id: [1, 'a'],
            meta: {type: 'table', ts: '1'},
            style: {},
            order: {id: [1, 'a'], path: [], index: [], ts: '1'},
        })).toEqual([]);
        expect(config.markVirtualParents?.({
            id: [2, 'a'],
            start: {id: [3, 'a'], at: 'before'},
            remove: false,
            type: 'annotation',
            data: {id: [4, 'a'], presentation: 'sidebar'},
            crossedSplits: [],
        })).toEqual([[4, 'a']]);
    });

    it('preserves poll metadata merge behavior through the registry', () => {
        const config = richTextCrdtConfig(emptyState());
        const current: RichBlockMeta = {
            type: 'poll',
            kind: 'rating',
            allowChange: true,
            votes: {alice: {type: 'single', optionId: '1', ts: '1'}},
            ts: '1',
        };
        const incoming: RichBlockMeta = {
            type: 'poll',
            kind: 'rating',
            allowChange: true,
            votes: {bob: {type: 'single', optionId: '2', ts: '2'}},
            ts: '2',
        };

        expect(config.mergeBlockMeta?.(current, incoming)).toEqual({
            ...incoming,
            votes: {
                alice: {type: 'single', optionId: '1', ts: '1'},
                bob: {type: 'single', optionId: '2', ts: '2'},
            },
        });
    });

    it('can build a CRDT config from an explicit registry', () => {
        const registry = createBlockEditorRegistry(defaultBlockEditorCrdtPlugins);

        expect(blockEditorCrdtConfigFromRegistry(registry).markBehavior).toEqual(
            defaultBlockEditorCrdtRegistry.crdtConfig().markBehavior,
        );
    });

    it('keeps annotation CRDT hooks scoped to the annotations plugin', () => {
        const annotationsRegistry = createBlockEditorRegistry([annotationsPlugin]);

        expect(annotationsRegistry.crdtConfig().markBehavior).toEqual({annotation: 'stacking'});
        expect(annotationsRegistry.crdtConfig().virtualParents).toBeUndefined();
    });

    it('declares annotation mark compatibility through the default CRDT plugins', () => {
        const registry = createBlockEditorRegistry(defaultBlockEditorCrdtPlugins);
        const state = emptyState();
        state.state.marks.annotation = {
            id: [1, 'a'],
            start: {id: [2, 'a'], at: 'before'},
            end: {id: [3, 'a'], at: 'after'},
            remove: false,
            type: 'annotation',
            data: {id: [4, 'a'], presentation: 'sidebar'},
            crossedSplits: [],
        };

        expect(blockEditorDocumentCompatibilityIssues(registry, {state})).toEqual([]);
    });

    it('allows richTextCrdtConfig callers to provide a registry', () => {
        const registry = createBlockEditorRegistry<RichBlockMeta>([]);

        expect(richTextCrdtConfig(emptyState(), registry)).toEqual({});
    });
});
