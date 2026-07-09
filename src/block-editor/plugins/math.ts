import type {JsonValue} from '../../block-crdt/types.js';
import {MATH_MARK, type MathRenderMode, mathMarkValueForMode, mathModeForRun} from '../inlineMarks.js';
import type {RichBlockMeta} from '../blockMeta.js';
import type {MathRenderer} from '../mathRendering.js';

import type {BlockEditorClipboardMarkHook, BlockEditorPlugin} from './types.js';
import {mathMarkToggleCommand} from './inlineCommandHandlers.js';
import {bundledPluginStyle} from './pluginStyles.js';

export {
    MATH_MARK,
    isMathMarkValue,
    mathDisplayModeFromMarkValue,
    mathMarkValueForMode,
    mathModeForRun,
    mathRangeAroundOffset,
    mathRangeAroundOffsetInRuns,
} from '../inlineMarks.js';
export type {MathMarkData, MathRenderMode} from '../inlineMarks.js';
export {BrowserMathJaxRenderer, FakeMathRenderer} from '../mathRendering.js';
export type {MathRenderer, MathRenderResult} from '../mathRendering.js';

const mathInlineRenderer = {
    id: 'render:math',
    markType: MATH_MARK,
    order: 50,
    decorate(chunk) {
        const mode = mathModeForRun(chunk.run);
        if (!mode) return;
        return {
            classNames: ['markMath', ...(mode === 'display' ? ['markMathDisplay'] : [])],
        };
    },
    replace(chunk, context) {
        const mode = mathModeForRun(chunk.run);
        if (!mode || !context.mathRenderer) return null;
        const key = mathSourceKey(context.blockId, chunk.blockStartOffset, chunk.blockEndOffset, mode);
        if (context.activeMathSourceKey === key || context.selectionIntersectsChunk(chunk)) {
            return null;
        }
        return renderMathPreview(
            context.blockId,
            chunk.text,
            mode,
            chunk.blockStartOffset,
            chunk.blockEndOffset,
            context.mathRenderer,
        );
    },
} satisfies NonNullable<BlockEditorPlugin<RichBlockMeta>['inlineRenderers']>[number];

const mathClipboardMarkHook: BlockEditorClipboardMarkHook<RichBlockMeta> = {
    id: 'clipboard:mark:math',
    type: 'math',
    markType: MATH_MARK,
    order: 3,
    serialize({run, startOffset, endOffset}) {
        const mode = mathModeForRun(run);
        if (!mode) return null;
        return {
            type: 'math',
            startOffset,
            endOffset,
            ...(mode === 'display' ? {data: {display: true}} : {}),
        };
    },
    validate: (mark) =>
        mark.data === undefined ||
        (typeof mark.data === 'object' &&
            mark.data !== null &&
            !Array.isArray(mark.data) &&
            ((mark.data as {display?: unknown}).display === undefined ||
                typeof (mark.data as {display?: unknown}).display === 'boolean')),
    dataForPaste: (mark) => {
        const display =
            typeof mark.data === 'object' &&
            mark.data !== null &&
            !Array.isArray(mark.data) &&
            (mark.data as {display?: unknown}).display === true;
        return mathMarkValueForMode(display ? 'display' : 'inline') as JsonValue;
    },
    wrapHtml({html, mark}) {
        const display =
            typeof mark.data === 'object' &&
            mark.data !== null &&
            !Array.isArray(mark.data) &&
            (mark.data as {display?: unknown}).display === true
                ? 'true'
                : 'false';
        return `<span data-umkehr-math-display="${display}">${html}</span>`;
    },
};

export const mathPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'math',
    marks: [{id: MATH_MARK, label: 'Math'}],
    commands: [
        mathMarkToggleCommand('mark:math', 'inline'),
        mathMarkToggleCommand('mark:display-math', 'display'),
    ],
    inlineRenderers: [mathInlineRenderer],
    clipboard: [{id: 'clipboard:math', marks: [mathClipboardMarkHook]}],
    toolbarItems: [
        {id: 'mark:math', group: 'Inline marks', label: 'Math', commandId: 'mark:math', order: 7},
        {
            id: 'mark:display-math',
            group: 'Inline marks',
            label: 'Display Math',
            commandId: 'mark:display-math',
            order: 8,
        },
    ],
    styles: [bundledPluginStyle('math', 'math.css', 30)],
};

const renderMathPreview = (
    blockId: string,
    source: string,
    mode: MathRenderMode,
    startOffset: number,
    endOffset: number,
    renderer: MathRenderer,
): HTMLElement => {
    const span = document.createElement(mode === 'display' ? 'div' : 'span');
    span.className = mode === 'display' ? 'mathPreview mathPreviewDisplay' : 'mathPreview mathPreviewInline';
    span.contentEditable = 'false';
    span.dataset.mathPreview = 'true';
    span.dataset.mathMode = mode;
    span.dataset.mathStartOffset = String(startOffset);
    span.dataset.mathEndOffset = String(endOffset);
    span.setAttribute('role', 'button');
    span.tabIndex = -1;

    const rendered = document.createElement('span');
    rendered.className = 'mathPreviewRendered';
    rendered.dataset.offsetSentinel = 'true';
    const result = renderer.render(source, mode, {
        fallbackKey: mathSourceFallbackKey(blockId, startOffset, mode),
    });
    if (result.type === 'html') {
        rendered.innerHTML = result.html;
    } else {
        rendered.textContent = result.text;
        span.classList.add('mathPreviewLiteral');
    }

    const offsetText = document.createElement('span');
    offsetText.className = 'mathPreviewOffsetText';
    offsetText.textContent = source;

    span.append(rendered, offsetText);
    return span;
};

const mathSourceFallbackKey = (
    blockId: string,
    startOffset: number,
    mode: MathRenderMode,
): string => `${blockId}\0${startOffset}\0${mode}`;

const mathSourceKey = (
    blockId: string,
    startOffset: number,
    endOffset: number,
    mode: MathRenderMode,
): string => `${blockId}:${startOffset}:${endOffset}:${mode}`;
