import {formattedMarkValues, type FormattedRun} from '../../block-crdt/index.js';
import type {Lamport} from '../../block-crdt/types.js';
import {lamportToString} from '../../block-crdt/utils.js';
import type {RichBlockMeta} from '../blockMeta.js';
import {
    ANNOTATION_MARK,
    annotationMarkBehavior,
    isAnnotationData,
    isActiveAnnotationData,
    type AnnotationMarkData,
    type AnnotationPresentation,
} from '../annotations.js';
import type {BlockEditorClipboardMarkHook, BlockEditorPlugin} from './types.js';
import {bundledPluginStyle} from './pluginStyles.js';
import {
    renderAnnotationFloating,
    renderAnnotationFooter,
    renderAnnotationSidebar,
} from './annotationRenderer.js';

export {
    ANNOTATION_MARK,
    annotationBodyBlockIds,
    annotationMarkBehavior,
    annotationVirtualParents,
    clearAnnotationBodyCodeLanguage,
    createAnnotation,
    deleteAnnotationBodyBackward,
    deleteAnnotationBodyForward,
    footnoteNumberByAnnotationId,
    isActiveAnnotationData,
    isAnnotationData,
    pasteAnnotationBodyTextWithMarkdownShortcuts,
    popoverTextByAnnotationId,
    removeAnnotationBodyBlock,
    removeAnnotationBodyCodeMark,
    removeAnnotationBodyLink,
    renderedAnnotationMapById,
    renderedAnnotations,
    renderedAnnotationsByPresentation,
    replaceAnnotationBodySelection,
    resolveAnnotation,
    setAnnotationBodyCodeMark,
    setAnnotationBodyLink,
    setAnnotationBodyText,
    splitAnnotationBodyBlock,
    toggleAnnotationBodyCodeMark,
    toggleAnnotationBodyMark,
} from '../annotations.js';
export type {
    AnnotationMarkData,
    AnnotationPresentation,
    CreateAnnotationResult,
    RenderedAnnotation,
} from '../annotations.js';

export const annotationMarkVirtualParents = (mark: {
    type: string;
    remove: boolean;
    data?: unknown;
}): readonly Lamport[] =>
    mark.type === ANNOTATION_MARK && !mark.remove && isAnnotationData(mark.data) ? [mark.data.id] : [];

const annotationInlineRenderer = {
    id: 'annotations.inline',
    markType: ANNOTATION_MARK,
    order: 60,
    decorate(chunk, context) {
        const annotationData = annotationDataForRun(chunk.run);
        if (!annotationData.length) return;
        const sidebarIds = annotationData
            .filter((data) => data.presentation === 'sidebar')
            .map((data) => lamportToString(data.id));
        const popoverIds = annotationData
            .filter((data) => data.presentation === 'popover')
            .map((data) => lamportToString(data.id))
            .filter((id, index, ids) => context.popoverTextById.has(id) && ids.indexOf(id) === index);
        return {
            classNames: ['markAnnotation', ...(popoverIds.length ? ['markPopover'] : [])],
            dataset: {
                sidebarAnnotationIds: sidebarIds.length ? uniqueIds(sidebarIds).join(' ') : undefined,
                popoverId: popoverIds[0],
                popoverIds: popoverIds.length ? popoverIds.join(' ') : undefined,
            },
            attributes: {
                'aria-label': popoverIds.length ? 'Popover' : undefined,
            },
        };
    },
    afterRun(chunk, nextChunk, context) {
        const currentIds = footnoteIdsForRun(chunk.run, context.footnoteNumberById);
        if (!currentIds.length) return [];
        const nextIds = nextChunk
            ? new Set(footnoteIdsForRun(nextChunk.run, context.footnoteNumberById))
            : new Set<string>();
        return currentIds
            .filter((id) => !nextIds.has(id))
            .sort((a, b) => (context.footnoteNumberById.get(a) ?? 0) - (context.footnoteNumberById.get(b) ?? 0))
            .map((id) => renderFootnoteReferenceNumber(context.footnoteNumberById.get(id) ?? 0));
    },
} satisfies NonNullable<BlockEditorPlugin<RichBlockMeta>['inlineRenderers']>[number];

const annotationClipboardMarkHook: BlockEditorClipboardMarkHook<RichBlockMeta> = {
    id: 'clipboard:mark:annotation',
    type: 'annotation',
    markType: ANNOTATION_MARK,
    order: 0,
    serialize({run, startOffset, endOffset}) {
        return annotationDataForRun(run).map((data) => ({
            type: 'annotation' as const,
            startOffset,
            endOffset,
            data: {
                originalId: lamportToString(data.id),
                presentation: data.presentation,
                ...(data.resolved ? {resolved: true} : {}),
            },
        }));
    },
    validate: (mark) => isClipboardAnnotationRef(mark.data),
    wrapHtml({html, mark, escapeAttribute}) {
        if (!isClipboardAnnotationRef(mark.data)) return html;
        const resolved = mark.data.resolved ? ` data-umkehr-annotation-resolved="true"` : '';
        return `<span data-umkehr-annotation-id="${escapeAttribute(mark.data.originalId)}" data-umkehr-annotation-presentation="${escapeAttribute(mark.data.presentation)}"${resolved}>${html}</span>`;
    },
};

export const annotationsPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'annotations',
    marks: [{id: ANNOTATION_MARK, label: 'Annotation'}],
    toolbarItems: [
        {
            id: 'annotation:sidebar',
            group: 'Annotations',
            label: 'Comment',
            order: 30,
            commandId: 'annotation:sidebar',
        },
        {
            id: 'annotation:footnote',
            group: 'Annotations',
            label: 'Footnote',
            order: 31,
            commandId: 'annotation:footnote',
        },
        {
            id: 'annotation:popover',
            group: 'Annotations',
            label: 'Popover',
            order: 32,
            commandId: 'annotation:popover',
        },
    ],
    commands: [
        {id: 'annotation:sidebar', handle: () => undefined},
        {id: 'annotation:footnote', handle: () => undefined},
        {id: 'annotation:popover', handle: () => undefined},
        {id: 'annotation:resolve', handle: () => undefined},
        {id: 'annotation:body-replace-selection', handle: () => undefined},
        {id: 'annotation:body-split-block', handle: () => undefined},
        {id: 'annotation:body-delete-backward', handle: () => undefined},
        {id: 'annotation:body-delete-forward', handle: () => undefined},
        {id: 'annotation:body-remove-block', handle: () => undefined},
        {id: 'annotation:body-toggle-mark', handle: () => undefined},
        {id: 'annotation:body-set-link', handle: () => undefined},
        {id: 'annotation:body-remove-link', handle: () => undefined},
        {id: 'annotation:body-toggle-code', handle: () => undefined},
        {id: 'annotation:body-set-code-language', handle: () => undefined},
        {id: 'annotation:body-clear-code-language', handle: () => undefined},
        {id: 'annotation:body-remove-code', handle: () => undefined},
    ],
    inlineRenderers: [annotationInlineRenderer],
    clipboard: [{id: 'clipboard:annotations', marks: [annotationClipboardMarkHook]}],
    destinationRenderers: [
        {id: 'annotations.sidebar', destination: 'sidebar', order: 20, render: renderAnnotationSidebar},
        {id: 'annotations.footer', destination: 'footer', order: 20, render: renderAnnotationFooter},
        {id: 'annotations.floating', destination: 'floating', order: 20, render: renderAnnotationFloating},
    ],
    crdt: {
        markBehavior: annotationMarkBehavior.markBehavior,
        markVirtualParents: annotationMarkVirtualParents,
    },
    styles: [bundledPluginStyle('annotations', 'annotations.css', 140)],
};

const annotationDataForRun = (run: FormattedRun): AnnotationMarkData[] =>
    formattedMarkValues(run, ANNOTATION_MARK).filter(isActiveAnnotationData);

const footnoteIdsForRun = (
    run: FormattedRun,
    footnoteNumberById: ReadonlyMap<string, number>,
): string[] =>
    uniqueIds(
        annotationDataForRun(run)
            .filter((data) => data.presentation === 'footnote')
            .map((data) => lamportToString(data.id))
            .filter((id) => footnoteNumberById.has(id)),
    );

const uniqueIds = (ids: readonly string[]): string[] => {
    const result: string[] = [];
    for (const id of ids) {
        if (!result.includes(id)) result.push(id);
    }
    return result;
};

const isClipboardAnnotationRef = (
    value: unknown,
): value is {originalId: string; presentation: AnnotationPresentation; resolved?: boolean} =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as {originalId?: unknown}).originalId === 'string' &&
    ['sidebar', 'footnote', 'popover'].includes((value as {presentation?: string}).presentation ?? '') &&
    ((value as {resolved?: unknown}).resolved === undefined ||
        typeof (value as {resolved?: unknown}).resolved === 'boolean');

const renderFootnoteReferenceNumber = (number: number): HTMLElement => {
    const sup = document.createElement('sup');
    sup.className = 'footnoteReferenceNumber';
    sup.dataset.offsetSentinel = 'true';
    sup.dataset.footnoteReference = 'true';
    sup.contentEditable = 'false';
    sup.textContent = String(number);
    return sup;
};
