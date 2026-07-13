/// <reference path="../optionalPreviewModules.d.ts" />

import {createElement} from 'react';

import type {CachedState} from '../../block-crdt/types.js';
import {clearCodeLanguage, removeCodeMark, setBlockMeta, setCodeMark, type CommandResult} from '../blockCommands.js';
import type {RichBlockMeta} from '../blockMeta.js';
import type {CodeBlockMeta} from './codeMeta.js';
import {codeMetaWithPreviewForRegistry, codePreviewRendererForMeta} from '../codePreviewRegistry.js';
import {CODE_MARK, codeLanguageFromMarkValue, isCodeMarkValue, type CodeTargetRange} from '../inlineMarks.js';
import {PreviewableCodeBlock} from '../mediaBlocks.js';
import {type EditorSelection} from '../selectionModel.js';
import type {RetainedSelectionSet} from '../selectionSet.js';

import type {BlockEditorCommand, BlockEditorCommandContext, BlockEditorCommandSpec, BlockEditorPlugin} from './types.js';
import {
    blockClipboardHooks,
    simpleRichBlockTypeSpec,
    simpleBlockClipboardHook,
} from './blockPluginUtils.js';
import {codeMarkToggleCommand} from './inlineCommandHandlers.js';
import {blockSlashCommand, toolbarItem} from './blockTypeMenu.js';
import {bundledPluginStyle} from './pluginStyles.js';
import {codeOptionPanel} from './codeOptionPanel.js';

export {
    CODE_MARK,
    codeLanguageForSelectionSegments,
    codeLanguageFromMarkValue,
    codeRangeAroundOffset,
    codeRangeAroundOffsetInRuns,
    isCodeMarkValue,
    normalizeStoredCodeLanguage,
} from '../inlineMarks.js';
export type {CodeTargetRange} from '../inlineMarks.js';
export {highlightCode, normalizeCodeLanguage} from '../syntaxHighlight.js';
export type {SyntaxToken} from '../syntaxHighlight.js';
export {PreviewableCodeBlock} from '../mediaBlocks.js';
export {
    CODE_PREVIEW_LANGUAGES,
    codeMetaWithPreviewForLanguage,
    codePreviewKindForLanguage,
    isPreviewableCodeMeta,
} from './codeMeta.js';
export type {CodeBlockMeta, CodePreviewKind} from './codeMeta.js';

let mermaidInitialized = false;
let mermaidLoadPromise: Promise<typeof import('mermaid')> | null = null;

const loadMermaid = () => {
    const testMermaid = (globalThis as {__umkehrTestMermaid?: typeof import('mermaid')['default']})
        .__umkehrTestMermaid;
    if (testMermaid) return Promise.resolve({default: testMermaid} as typeof import('mermaid'));
    mermaidLoadPromise ??= import('mermaid');
    return mermaidLoadPromise;
};

const ensureMermaidInitialized = async () => {
    const mermaid = await loadMermaid();
    if (mermaidInitialized) return mermaid.default;
    mermaid.default.initialize({startOnLoad: false, securityLevel: 'strict'});
    mermaidInitialized = true;
    return mermaid.default;
};

const parseJsonOrYaml = (source: string, parseYaml: (value: string) => unknown): unknown => {
    try {
        return JSON.parse(source);
    } catch {
        return parseYaml(source);
    }
};

const codeBlockRenderer = {
    id: 'render:code',
    blockType: 'code',
    render(node, context) {
        const meta = node.block.block.meta;
        if (meta.type !== 'code') return null;
        const editor = context.blocks.renderEditableBlock(node);
        const renderer = codePreviewRendererForMeta(context.registry, meta);
        if (!renderer) return editor;
        return createElement(PreviewableCodeBlock, {
            blockId: node.id,
            renderer,
            source: context.blocks.nodeText(node),
            editor,
        });
    },
} satisfies NonNullable<BlockEditorPlugin<RichBlockMeta>['blockRenderers']>[number];

const codeInlineRenderer = {
    id: 'render:code',
    markType: CODE_MARK,
    order: 30,
    decorate(chunk) {
        const value = chunk.run.marks[CODE_MARK];
        if (!isCodeMarkValue(value)) return;
        const language = typeof value === 'string' ? codeLanguageFromMarkValue(value) : '';
        return {
            classNames: ['markCode', ...(language ? ['markCodeHighlighted'] : [])],
            dataset: {
                codeLanguage: language,
                codeStartOffset: String(chunk.blockStartOffset),
                codeEndOffset: String(chunk.blockEndOffset),
            },
        };
    },
} satisfies NonNullable<BlockEditorPlugin<RichBlockMeta>['inlineRenderers']>[number];

type CodeRangesPayload = {
    ranges: readonly CodeTargetRange[];
};

type CodeSetLanguagePayload = CodeRangesPayload & {
    language: string;
};

type CodeBlockLanguagePayload = {
    blockId: string;
    language: string;
};

type CodeBlockPreviewPayload = {
    blockId: string;
    enabled: boolean;
};

const primitiveCommandContext = (context: BlockEditorCommandContext<RichBlockMeta>) => ({
    actor: context.clock.actor,
    nextTs: context.clock.nextTs,
});

const codeSetLanguageCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'mark:code-set-language', CodeSetLanguagePayload>
> = {
    id: 'mark:code-set-language',
    handle: (command, context) => {
        const result = runCodeRangeCommand(context, command.payload.ranges, (state, range) =>
            setCodeMark(state, rangeSelectionFromRange(range), command.payload.language, primitiveCommandContext(context)),
        );
        return {...result, effects: [{type: 'close-code-popover'}]};
    },
};

const codeClearLanguageCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'mark:code-clear-language', CodeRangesPayload>
> = {
    id: 'mark:code-clear-language',
    handle: (command, context) => {
        const result = runCodeRangeCommand(context, command.payload.ranges, (state, range) =>
            clearCodeLanguage(state, rangeSelectionFromRange(range), primitiveCommandContext(context)),
        );
        return {...result, effects: [{type: 'close-code-popover'}]};
    },
};

const codeRemoveCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'mark:code-remove', CodeRangesPayload>
> = {
    id: 'mark:code-remove',
    handle: (command, context) => {
        const result = runCodeRangeCommand(context, command.payload.ranges, (state, range) =>
            removeCodeMark(state, rangeSelectionFromRange(range), primitiveCommandContext(context)),
        );
        return {...result, effects: [{type: 'close-code-popover'}]};
    },
};

const codeBlockLanguageCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'code:set-language', CodeBlockLanguagePayload>
> = {
    id: 'code:set-language',
    handle: (command, context) => {
        const block = context.state.state.blocks[command.payload.blockId];
        if (!block || block.meta.type !== 'code') {
            return {state: context.state, ops: [], selection: context.selection};
        }
        const nextMeta = codeMetaWithPreviewForRegistry(
            context.registry,
            {
                type: 'code',
                language: command.payload.language,
                ...(block.meta.preview ? {preview: block.meta.preview} : {}),
                ts: context.clock.nextTs(),
            },
            !!block.meta.preview,
        );
        const result = setBlockMeta(context.state, command.payload.blockId, {...nextMeta});
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const codeBlockPreviewCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'code:set-preview', CodeBlockPreviewPayload>
> = {
    id: 'code:set-preview',
    handle: (command, context) => {
        const block = context.state.state.blocks[command.payload.blockId];
        if (!block || block.meta.type !== 'code') {
            return {state: context.state, ops: [], selection: context.selection};
        }
        const result = setBlockMeta(
            context.state,
            command.payload.blockId,
            codeMetaWithPreviewForRegistry(
                context.registry,
                {...block.meta, ts: context.clock.nextTs()},
                command.payload.enabled,
            ),
        );
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

export const codePlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'code',
    blockTypes: [
        simpleRichBlockTypeSpec<CodeBlockMeta>(
            'code',
            (meta) =>
                typeof meta.language === 'string' &&
                (meta.preview === undefined || meta.preview === 'mermaid' || meta.preview === 'vega-lite'),
        ),
    ],
    marks: [{id: CODE_MARK, label: 'Code'}],
    commands: [
        codeMarkToggleCommand(),
        codeSetLanguageCommand,
        codeClearLanguageCommand,
        codeRemoveCommand,
        codeBlockLanguageCommand,
        codeBlockPreviewCommand,
    ],
    blockRenderers: [codeBlockRenderer],
    inlineRenderers: [codeInlineRenderer],
    optionPanels: [codeOptionPanel],
    clipboard: [
        blockClipboardHooks('clipboard:code', [
            simpleBlockClipboardHook('code', {htmlTag: () => 'pre'}),
        ]),
    ],
    toolbarItems: [
        toolbarItem('block-type:code', 'Block type', 'Code'),
        {id: 'mark:code', group: 'Inline marks', label: 'Code', commandId: 'mark:code', order: 6},
    ],
    slashCommands: [blockSlashCommand('code', 'Code', ['pre'])],
    styles: [bundledPluginStyle('code', 'code.css', 100)],
};

const runCodeRangeCommand = (
    context: BlockEditorCommandContext<RichBlockMeta>,
    ranges: readonly CodeTargetRange[],
    command: (
        state: CachedState<RichBlockMeta>,
        range: CodeTargetRange,
    ) => Pick<CommandResult, 'state' | 'ops'>,
): {state: CachedState<RichBlockMeta>; ops: CommandResult['ops']; selection: RetainedSelectionSet} => {
    let working = context.state;
    const ops: CommandResult['ops'] = [];
    for (const range of ranges) {
        const result = command(working, range);
        working = result.state;
        ops.push(...result.ops);
    }
    return {state: working, ops, selection: context.selection};
};

const rangeSelectionFromRange = (range: CodeTargetRange): EditorSelection => ({
    type: 'range',
    anchor: {blockId: range.blockId, offset: range.startOffset},
    focus: {blockId: range.blockId, offset: range.endOffset},
});

export const codeMermaidPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'code/mermaid',
    requires: ['code'],
    toolbarItems: [toolbarItem('block-type:mermaid', 'Block type', 'Mermaid diagram')],
    slashCommands: [blockSlashCommand('mermaid', 'Mermaid diagram', ['diagram', 'chart', 'flowchart', 'mermaid'])],
    codePreviewRenderers: [
        {
            id: 'code/mermaid:preview',
            languages: ['mermaid'],
            previewKind: 'mermaid',
            label: 'Mermaid diagram',
            emptyLabel: 'Empty diagram',
            loadingLabel: 'Rendering diagram...',
            errorLabel: 'Unable to render Mermaid diagram.',
            async render(source, renderId) {
                const mermaid = await ensureMermaidInitialized();
                const result = await mermaid.render(renderId, source);
                return {html: result.svg};
            },
        },
    ],
};

export const codeVegaPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'code/vega',
    requires: ['code'],
    toolbarItems: [toolbarItem('block-type:vega-lite', 'Block type', 'Vega-Lite chart')],
    slashCommands: [blockSlashCommand('vega-lite', 'Vega-Lite chart', ['chart', 'graph', 'vega', 'visualization'])],
    codePreviewRenderers: [
        {
            id: 'code/vega:preview',
            languages: ['vega-lite', 'vegalite'],
            previewKind: 'vega-lite',
            label: 'Vega-Lite chart',
            emptyLabel: 'Empty chart',
            loadingLabel: 'Rendering chart...',
            errorLabel: 'Unable to render Vega-Lite chart.',
            async render(source, renderId) {
                const [vegaLite, vega, yaml] = await Promise.all([
                    import('vega-lite'),
                    import('vega'),
                    import('yaml'),
                ]);
                const spec = parseJsonOrYaml(source, yaml.parse) as Parameters<typeof vegaLite.compile>[0];
                const compiled = vegaLite.compile(spec).spec;
                const view = new vega.View(vega.parse(compiled), {renderer: 'none'});
                const svg = await view.toSVG();
                await view.finalize();
                return {html: `<div id="${renderId}">${svg}</div>`};
            },
        },
    ],
};
