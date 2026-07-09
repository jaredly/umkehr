import {describe, expect, it} from 'vitest';

import {createBlockEditorRegistry} from './registry.js';
import {
    assertBlockEditorDocumentPluginsAvailable,
    blockEditorDocumentCompatibilityIssues,
    BlockEditorPluginLoadError,
} from './compatibility.js';
import {codeMermaidPlugin, codePlugin, codeVegaPlugin} from './code.js';
import type {BlockEditorPlugin} from './types.js';
import type {CachedState} from '../../block-crdt/types.js';

type TestMeta =
    | {type: 'paragraph'; ts: string}
    | {type: 'code'; language: string; preview?: 'mermaid' | 'vega-lite'; ts: string}
    | {type: 'poll'; ts: string}
    | {type: 'card'; ts: string};

const emptyState = (): CachedState<TestMeta> => ({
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

const plugin = (input: BlockEditorPlugin<TestMeta>): BlockEditorPlugin<TestMeta> => input;

const addBlock = (state: CachedState<TestMeta>, id: string, meta: TestMeta) => {
    state.state.blocks[id] = {
        id: [1, id],
        meta,
        style: {},
        order: {id: [1, id], path: [], index: [], ts: '1'},
    };
};

describe('block editor document plugin compatibility', () => {
    it('allows paragraph blocks without plugins', () => {
        const state = emptyState();
        state.state.blocks.p = {
            id: [1, 'a'],
            meta: {type: 'paragraph', ts: '1'},
            style: {},
            order: {id: [1, 'a'], path: [], index: [], ts: '1'},
        };

        const issues = blockEditorDocumentCompatibilityIssues(createBlockEditorRegistry<TestMeta>([]), {state});

        expect(issues).toEqual([]);
    });

    it('reports missing block, mark, embed, and selection plugins', () => {
        const state = emptyState();
        state.state.blocks.poll = {
            id: [1, 'a'],
            meta: {type: 'poll', ts: '1'},
            style: {},
            order: {id: [1, 'a'], path: [], index: [], ts: '1'},
        };
        state.state.marks.bold = {
            id: [2, 'a'],
            start: {id: [3, 'a'], at: 'before'},
            remove: false,
            type: 'bold',
            crossedSplits: [],
        };
        state.state.marks.date = {
            id: [4, 'a'],
            start: {id: [5, 'a'], at: 'before'},
            remove: false,
            type: 'embed',
            data: {type: 'date', value: '2026-06-28'},
            crossedSplits: [],
        };

        const issues = blockEditorDocumentCompatibilityIssues(createBlockEditorRegistry<TestMeta>([]), {
            state,
            selections: [{id: 'sel-1', selection: {type: 'table-cells'}}],
        });

        expect(issues).toEqual([
            {type: 'block', id: 'poll', blockType: 'poll'},
            {type: 'mark', id: 'bold', markType: 'bold'},
            {type: 'mark', id: 'date', markType: 'embed'},
            {type: 'inline-embed', id: 'date', embedType: 'date'},
            {type: 'selection', id: 'sel-1', selectionType: 'table-cells'},
        ]);
    });

    it('accepts document features declared by plugins', () => {
        const state = emptyState();
        state.state.blocks.poll = {
            id: [1, 'a'],
            meta: {type: 'poll', ts: '1'},
            style: {},
            order: {id: [1, 'a'], path: [], index: [], ts: '1'},
        };
        state.state.marks.bold = {
            id: [2, 'a'],
            start: {id: [3, 'a'], at: 'before'},
            remove: false,
            type: 'bold',
            crossedSplits: [],
        };
        state.state.marks.date = {
            id: [4, 'a'],
            start: {id: [5, 'a'], at: 'before'},
            remove: false,
            type: 'embed',
            data: {type: 'date', value: '2026-06-28'},
            crossedSplits: [],
        };

        const registry = createBlockEditorRegistry<TestMeta>([
            plugin({id: 'polls', blockTypes: [{id: 'poll'}]}),
            plugin({id: 'marks', marks: [{id: 'bold'}, {id: 'embed'}]}),
            plugin({id: 'date', inlineEmbeds: [{id: 'date'}]}),
            plugin({id: 'table', selectionTypes: [{id: 'table-cells'}]}),
        ]);

        expect(
            blockEditorDocumentCompatibilityIssues(registry, {
                state,
                selections: [{id: 'sel-1', selection: {type: 'table-cells'}}],
            }),
        ).toEqual([]);
    });

    it('throws a load error with actionable issue details', () => {
        const state = emptyState();
        state.state.blocks.card = {
            id: [1, 'a'],
            meta: {type: 'card', ts: '1'},
            style: {},
            order: {id: [1, 'a'], path: [], index: [], ts: '1'},
        };

        expect(() => assertBlockEditorDocumentPluginsAvailable(createBlockEditorRegistry<TestMeta>([]), {state}))
            .toThrow(BlockEditorPluginLoadError);
    });

    it('allows plain code metadata with the code plugin only', () => {
        const state = emptyState();
        addBlock(state, 'code', {type: 'code', language: 'ts', ts: '1'});

        expect(
            blockEditorDocumentCompatibilityIssues(
                createBlockEditorRegistry<TestMeta>([codePlugin as BlockEditorPlugin<TestMeta>]),
                {state},
            ),
        ).toEqual([]);
    });

    it('reports Mermaid preview metadata without the Mermaid renderer plugin', () => {
        const state = emptyState();
        addBlock(state, 'diagram', {type: 'code', language: 'mermaid', preview: 'mermaid', ts: '1'});

        expect(
            blockEditorDocumentCompatibilityIssues(
                createBlockEditorRegistry<TestMeta>([codePlugin as BlockEditorPlugin<TestMeta>]),
                {state},
            ),
        ).toEqual([{type: 'code-preview', id: 'diagram', previewKind: 'mermaid', language: 'mermaid'}]);
    });

    it('accepts Mermaid preview metadata when the Mermaid renderer plugin is registered', () => {
        const state = emptyState();
        addBlock(state, 'diagram', {type: 'code', language: 'mermaid', preview: 'mermaid', ts: '1'});

        expect(
            blockEditorDocumentCompatibilityIssues(
                createBlockEditorRegistry<TestMeta>([
                    codePlugin as BlockEditorPlugin<TestMeta>,
                    codeMermaidPlugin as BlockEditorPlugin<TestMeta>,
                ]),
                {state},
            ),
        ).toEqual([]);
    });

    it('accepts Vega-Lite preview metadata for both language aliases with the Vega renderer plugin', () => {
        const state = emptyState();
        addBlock(state, 'vega-lite', {type: 'code', language: 'vega-lite', preview: 'vega-lite', ts: '1'});
        addBlock(state, 'vegalite', {type: 'code', language: 'vegalite', preview: 'vega-lite', ts: '1'});

        expect(
            blockEditorDocumentCompatibilityIssues(
                createBlockEditorRegistry<TestMeta>([
                    codePlugin as BlockEditorPlugin<TestMeta>,
                    codeVegaPlugin as BlockEditorPlugin<TestMeta>,
                ]),
                {state},
            ),
        ).toEqual([]);
    });

    it('reports preview kind and language mismatches', () => {
        const state = emptyState();
        addBlock(state, 'mismatch', {type: 'code', language: 'mermaid', preview: 'vega-lite', ts: '1'});

        expect(
            blockEditorDocumentCompatibilityIssues(
                createBlockEditorRegistry<TestMeta>([
                    codePlugin as BlockEditorPlugin<TestMeta>,
                    codeMermaidPlugin as BlockEditorPlugin<TestMeta>,
                    codeVegaPlugin as BlockEditorPlugin<TestMeta>,
                ]),
                {state},
            ),
        ).toEqual([{type: 'code-preview', id: 'mismatch', previewKind: 'vega-lite', language: 'mermaid'}]);
    });
});
