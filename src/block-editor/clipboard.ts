import {
    blockContents,
    formattedMarkValues,
    isDeleted,
    markRangeOp,
    materializeFormattedBlocks,
    orderedCharIdsForBlock,
    type FormattedBlock,
    type FormattedRun,
} from '../block-crdt/index.js';
import {lamportToString, parseLamportString} from '../block-crdt/utils.js';
import type {JsonValue, Lamport} from '../block-crdt/types.js';
import {annotationBodyBlockIds} from './annotations';
import {LINK_MARK, MATH_MARK, mathDisplayModeFromMarkValue, mathMarkValueForMode} from './inlineMarks';
import {
    INLINE_EMBED_MARK,
    INLINE_EMBED_TEXT,
    inlineEmbedPlugins,
    isInlineEmbedData,
    plainTextForInlineEmbed,
} from './inlineEmbeds';
import {
    highlightIngredientLine,
    type IngredientHighlightClassName,
} from './ingredientHighlight';
import {
    editableBlockIds,
    normalizeSelectionSegments,
    segmentText,
    selectedBlockIdsForSelection,
    selectedTopLevelBlockIdsForSelection,
    tableCellRectangleForSelection,
    tableCellsForSelection,
    tableRowsForSelection,
    visibleSubtreeBlockIds,
    type EditorSelection,
} from './selectionModel';
import type {
    BlockEditorClipboardBlockHook,
    BlockEditorClipboardHtmlDecoration,
    BlockEditorClipboardMarkHook,
    BlockEditorClipboardResourceHook,
    BlockEditorClipboardSelectionHook,
    BlockEditorRegistry,
} from './plugins/types.js';
import {selectedBlockIdsFromRegistry} from './selectionPlugins.js';
import {
    codePreviewKindForLanguage,
    blockStyleHasDocumentValues,
    documentStyleFromBlockStyle,
    isSlideDeckFooterMode,
    isSlideTransition,
    normalizeRichBlockStyleValue,
    type PreviewMetadata,
    type RichBlockDocumentStyle,
    type RichBlockStyleAttribute,
    type RichBlockMeta,
} from './blockMeta';
import {isPollMeta} from './pollBlocks';
import {isSerializedImageAttachment, type SerializedImageAttachment} from './attachments';
import {
    ANNOTATION_MARK,
    annotationMarkBehavior,
    richTextVirtualParents,
    type AnnotationMarkData,
    type AnnotationPresentation,
} from './virtualParents';
import {
    mergeOverlappingRanges,
    resolveSelectionSet,
    type RetainedSelectionSet,
} from './selectionSet';
import type {CachedState} from '../block-crdt/types.js';

export const BLOCK_RICH_TEXT_MIME = 'application/x-umkehr-block-rich-text+json';
const HTML_PAYLOAD_PREFIX = 'umkehr-block-rich-text:';

export type ClipboardBooleanMarkType = 'bold' | 'italic' | 'strikethrough' | 'underline';
export type ClipboardInlineMarkType = ClipboardBooleanMarkType | 'link' | 'annotation' | 'embed' | 'math';

export type ClipboardInlineFeatureSet = {
    booleanMarks?: ReadonlySet<ClipboardBooleanMarkType>;
    links?: boolean;
    math?: boolean;
    annotations?: boolean;
    inlineEmbeds?: ReadonlySet<string>;
};

export type ClipboardBlockFeatureSet = {
    blockTypes: ReadonlySet<string> | null;
};

type NormalizedClipboardInlineFeatureSet = {
    booleanMarks: ReadonlySet<ClipboardBooleanMarkType>;
    links: boolean;
    math: boolean;
    annotations: boolean;
    inlineEmbeds: ReadonlySet<string> | null;
};

export type ClipboardMarkRange = {
    type: ClipboardInlineMarkType;
    startOffset: number;
    endOffset: number;
    data?: unknown;
};

export type ClipboardFragment = {
    text: string;
    meta: RichBlockMeta;
    style?: RichBlockDocumentStyle;
    marks: ClipboardMarkRange[];
    sourceBlockId?: string;
};

export type ClipboardAnnotation = {
    originalId: string;
    presentation: AnnotationPresentation;
    resolved?: boolean;
    bodyBlocks: ClipboardFragment[];
};

export type RichClipboardPayload = {
    version: 1;
    plainText: string;
    html: string;
    fragments: ClipboardFragment[];
    annotations: ClipboardAnnotation[];
    attachments?: SerializedImageAttachment[];
    tsv?: string;
    sourceSelectionType?: 'block' | 'table-cells';
};

type FragmentBuildResult = {
    fragment: ClipboardFragment;
    annotationRefs: ClipboardAnnotationRef[];
};

const INLINE_MARK_TYPES = new Set<ClipboardInlineMarkType>([
    'bold',
    'italic',
    'strikethrough',
    'underline',
    'link',
    'annotation',
    'embed',
    'math',
]);

const PRESENTATIONS = new Set<AnnotationPresentation>(['sidebar', 'footnote', 'popover']);
const ALL_CLIPBOARD_BOOLEAN_MARKS: readonly ClipboardBooleanMarkType[] = [
    'bold',
    'italic',
    'strikethrough',
    'underline',
];

const normalizeClipboardInlineFeatures = (
    features: ClipboardInlineFeatureSet = {},
): NormalizedClipboardInlineFeatureSet => ({
    booleanMarks: features.booleanMarks ?? new Set(ALL_CLIPBOARD_BOOLEAN_MARKS),
    links: features.links ?? true,
    math: features.math ?? true,
    annotations: features.annotations ?? true,
    inlineEmbeds: features.inlineEmbeds ?? null,
});

export type BlockEditorClipboardPlan = {
    markHooks: readonly BlockEditorClipboardMarkHook<RichBlockMeta>[];
    markHooksByType: ReadonlyMap<string, readonly BlockEditorClipboardMarkHook<RichBlockMeta>[]>;
    blockHooksByType: ReadonlyMap<string, BlockEditorClipboardBlockHook<RichBlockMeta>>;
    resourceHooks: readonly BlockEditorClipboardResourceHook<RichBlockMeta>[];
    selectionHooksByType: ReadonlyMap<string, BlockEditorClipboardSelectionHook<RichBlockMeta>>;
};

export const clipboardPlanFromRegistry = (
    registry: Pick<BlockEditorRegistry<RichBlockMeta>, 'clipboard'>,
): BlockEditorClipboardPlan => {
    const clipboardHooks = [...registry.clipboard.values()];
    return makeClipboardPlan({
        marks: clipboardHooks.flatMap((hooks) => [...(hooks.marks ?? []), ...(hooks.inlineEmbeds ?? [])]),
        blocks: [coreParagraphClipboardBlockHook, ...clipboardHooks.flatMap((hooks) => [...(hooks.blocks ?? [])])],
        resources: clipboardHooks.flatMap((hooks) => [...(hooks.resources ?? [])]),
        selections: clipboardHooks.flatMap((hooks) => [...(hooks.selections ?? [])]),
    });
};

export const clipboardPlanFromFeatures = (
    inlineFeatures?: ClipboardInlineFeatureSet,
    blockFeatures?: ClipboardBlockFeatureSet,
    tableClipboardAvailable = true,
): BlockEditorClipboardPlan => {
    const normalizedInlineFeatures = normalizeClipboardInlineFeatures(inlineFeatures);
    const marks: BlockEditorClipboardMarkHook<RichBlockMeta>[] = [];
    for (const type of ALL_CLIPBOARD_BOOLEAN_MARKS) {
        if (normalizedInlineFeatures.booleanMarks.has(type)) marks.push(booleanClipboardMarkHook(type));
    }
    if (normalizedInlineFeatures.links) marks.push(linkClipboardMarkHook);
    if (normalizedInlineFeatures.annotations) marks.push(annotationClipboardMarkHook);
    if (normalizedInlineFeatures.math) marks.push(mathClipboardMarkHook);
    if (!normalizedInlineFeatures.inlineEmbeds || normalizedInlineFeatures.inlineEmbeds.has('date')) {
        marks.push(dateClipboardInlineEmbedHook);
    }

    const blockTypes = blockFeatures?.blockTypes;
    const blocks = ALL_CLIPBOARD_BLOCK_TYPES
        .filter((blockType) => blockType === 'paragraph' || !blockTypes || blockTypes.has(blockType))
        .map(legacyClipboardBlockHook);
    const resources = blockTypes && !blockTypes.has('image') ? [] : [imageClipboardResourceHook];
    const selections = tableClipboardAvailable ? [tableClipboardSelectionHook] : [];

    return makeClipboardPlan({marks, blocks, resources, selections});
};

const makeClipboardPlan = (context: {
    marks: readonly BlockEditorClipboardMarkHook<RichBlockMeta>[];
    blocks: readonly BlockEditorClipboardBlockHook<RichBlockMeta>[];
    resources: readonly BlockEditorClipboardResourceHook<RichBlockMeta>[];
    selections: readonly BlockEditorClipboardSelectionHook<RichBlockMeta>[];
}): BlockEditorClipboardPlan => {
    const markHooks = context.marks.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id));
    const markHooksByType = new Map<string, BlockEditorClipboardMarkHook<RichBlockMeta>[]>();
    for (const hook of markHooks) {
        const hooks = markHooksByType.get(hook.type) ?? [];
        hooks.push(hook);
        markHooksByType.set(hook.type, hooks);
    }
    const blockHooksByType = new Map<string, BlockEditorClipboardBlockHook<RichBlockMeta>>();
    for (const hook of context.blocks) {
        if (!blockHooksByType.has(hook.blockType)) blockHooksByType.set(hook.blockType, hook);
    }
    const selectionHooksByType = new Map<string, BlockEditorClipboardSelectionHook<RichBlockMeta>>();
    for (const hook of context.selections) {
        if (!selectionHooksByType.has(hook.selectionType)) selectionHooksByType.set(hook.selectionType, hook);
    }
    return {
        markHooks,
        markHooksByType,
        blockHooksByType,
        resourceHooks: [...context.resources],
        selectionHooksByType,
    };
};

export const clipboardMarkHooksForMark = (
    plan: BlockEditorClipboardPlan,
    mark: ClipboardMarkRange,
): readonly BlockEditorClipboardMarkHook<RichBlockMeta>[] =>
    (plan.markHooksByType.get(mark.type) ?? []).filter((hook) => !hook.matches || hook.matches(mark));

const clipboardMarkEnabled = (mark: ClipboardMarkRange, plan: BlockEditorClipboardPlan): boolean =>
    clipboardMarkHooksForMark(plan, mark).some((hook) => !hook.validate || hook.validate(mark));

const coreParagraphClipboardBlockHook: BlockEditorClipboardBlockHook<RichBlockMeta> = {
    id: 'clipboard:block:paragraph',
    blockType: 'paragraph',
};

const ALL_CLIPBOARD_BLOCK_TYPES: readonly RichBlockMeta['type'][] = [
    'paragraph',
    'blockquote',
    'recipe_ingredient',
    'table',
    'columns',
    'slide_deck',
    'slide',
    'poll',
    'heading',
    'list_item',
    'todo',
    'code',
    'callout',
    'image',
    'preview',
];

const legacyClipboardBlockHook = (blockType: RichBlockMeta['type']): BlockEditorClipboardBlockHook<RichBlockMeta> => {
    if (blockType === 'heading') {
        return {
            id: 'clipboard:block:heading',
            blockType,
            htmlTag: ({fragment}) => fragment.meta.type === 'heading' ? `h${fragment.meta.level}` : 'p',
        };
    }
    if (blockType === 'blockquote') return {id: 'clipboard:block:blockquote', blockType, htmlTag: () => 'blockquote'};
    if (blockType === 'code') return {id: 'clipboard:block:code', blockType, htmlTag: () => 'pre'};
    if (blockType === 'list_item') return {id: 'clipboard:block:list-item', blockType, htmlTag: () => 'li'};
    if (blockType === 'preview') return previewClipboardBlockHook;
    if (blockType === 'recipe_ingredient') return ingredientClipboardBlockHook;
    if (blockType === 'image') return {id: 'clipboard:block:image', blockType, preserveEmpty: true};
    return {id: `clipboard:block:${blockType}`, blockType};
};

const previewClipboardBlockHook: BlockEditorClipboardBlockHook<RichBlockMeta> = {
    id: 'clipboard:block:preview',
    blockType: 'preview',
    renderHtml({fragment, innerHtml, attributes, escapeHtml, escapeAttribute}) {
        if (fragment.meta.type !== 'preview') return null;
        const title = fragment.meta.preview?.title || fragment.meta.url;
        const link = `<a href="${escapeAttribute(fragment.meta.url)}">${escapeHtml(title)}</a>`;
        const body = innerHtml ? `${link}<br>${innerHtml}` : link;
        return `<p${attributes} data-umkehr-preview-url="${escapeAttribute(fragment.meta.url)}">${body}</p>`;
    },
};

const ingredientClipboardBlockHook: BlockEditorClipboardBlockHook<RichBlockMeta> = {
    id: 'clipboard:block:recipe-ingredient',
    blockType: 'recipe_ingredient',
    htmlDecorations: ({fragment}) => highlightIngredientLine(fragment.text).map((token) => ({
        startOffset: token.startOffset,
        endOffset: token.endOffset,
        type: token.className,
    })),
    wrapHtmlDecoration({html, decoration, marks}) {
        if (
            (decoration.type === 'ingredient-amount' || decoration.type === 'ingredient-unit') &&
            !marks.some((mark) => mark.type === 'bold')
        ) {
            return `<strong>${html}</strong>`;
        }
        if (decoration.type === 'ingredient-prep' && !marks.some((mark) => mark.type === 'italic')) {
            return `<em>${html}</em>`;
        }
        if (decoration.type === 'ingredient-name') {
            return `<span style="color: #1e7f4f">${html}</span>`;
        }
        return html;
    },
};

const booleanClipboardMarkHook = (type: ClipboardBooleanMarkType): BlockEditorClipboardMarkHook<RichBlockMeta> => ({
    id: `clipboard:mark:${type}`,
    type,
    markType: type,
    order: htmlMarkRank(type),
    serialize({run, startOffset, endOffset}) {
        return run.marks[type] === true ? {type, startOffset, endOffset} : null;
    },
    validate: (mark) => mark.data === undefined || mark.data === true,
    dataForPaste: () => undefined,
    wrapHtml({html}) {
        if (type === 'bold') return `<strong>${html}</strong>`;
        if (type === 'italic') return `<em>${html}</em>`;
        if (type === 'strikethrough') return `<s>${html}</s>`;
        return `<u>${html}</u>`;
    },
});

const linkClipboardMarkHook: BlockEditorClipboardMarkHook<RichBlockMeta> = {
    id: 'clipboard:mark:link',
    type: 'link',
    markType: LINK_MARK,
    order: htmlMarkRank('link'),
    serialize({run, startOffset, endOffset}) {
        const href = run.marks[LINK_MARK];
        return typeof href === 'string' ? {type: 'link', startOffset, endOffset, data: href} : null;
    },
    validate: (mark) => typeof mark.data === 'string',
    dataForPaste: (mark) => typeof mark.data === 'string' ? mark.data : null,
    wrapHtml({html, mark, escapeAttribute}) {
        return typeof mark.data === 'string' ? `<a href="${escapeAttribute(mark.data)}">${html}</a>` : html;
    },
};

const mathClipboardMarkHook: BlockEditorClipboardMarkHook<RichBlockMeta> = {
    id: 'clipboard:mark:math',
    type: 'math',
    markType: MATH_MARK,
    order: htmlMarkRank('math'),
    serialize({run, startOffset, endOffset}) {
        const mathMode = mathDisplayModeFromMarkValue(run.marks[MATH_MARK]);
        if (!mathMode) return null;
        return {
            type: 'math',
            startOffset,
            endOffset,
            ...(mathMode === 'display' ? {data: {display: true}} : {}),
        };
    },
    validate: (mark) => mark.data === undefined || isClipboardMathData(mark.data),
    dataForPaste: (mark) => {
        const mode = isClipboardMathData(mark.data) && mark.data.display ? 'display' : 'inline';
        return mathMarkValueForMode(mode) as JsonValue;
    },
    wrapHtml({html, mark}) {
        const display = isClipboardMathData(mark.data) && mark.data.display ? 'true' : 'false';
        return `<span data-umkehr-math-display="${display}">${html}</span>`;
    },
};

const annotationClipboardMarkHook: BlockEditorClipboardMarkHook<RichBlockMeta> = {
    id: 'clipboard:mark:annotation',
    type: 'annotation',
    markType: ANNOTATION_MARK,
    order: htmlMarkRank('annotation'),
    serialize({run, startOffset, endOffset}) {
        return formattedMarkValues(run, ANNOTATION_MARK)
            .filter(isAnnotationMarkData)
            .map((data) => {
                const ref: ClipboardAnnotationRef = {
                    originalId: lamportToString(data.id),
                    presentation: data.presentation,
                    ...(data.resolved ? {resolved: true} : {}),
                };
                return {type: 'annotation' as const, startOffset, endOffset, data: ref};
            });
    },
    validate: (mark) => isClipboardAnnotationRef(mark.data),
    wrapHtml({html, mark, escapeAttribute}) {
        if (!isClipboardAnnotationRef(mark.data)) return html;
        const resolved = mark.data.resolved ? ` data-umkehr-annotation-resolved="true"` : '';
        return `<span data-umkehr-annotation-id="${escapeAttribute(mark.data.originalId)}" data-umkehr-annotation-presentation="${escapeAttribute(mark.data.presentation)}"${resolved}>${html}</span>`;
    },
};

const dateClipboardInlineEmbedHook: BlockEditorClipboardMarkHook<RichBlockMeta> = {
    id: 'clipboard:inline-embed:date',
    type: 'embed',
    markType: INLINE_EMBED_MARK,
    order: htmlMarkRank('embed'),
    matches: (mark) => isInlineEmbedData(mark.data) && mark.data.type === 'date',
    serialize({run, startOffset, endOffset}) {
        const embed = run.marks[INLINE_EMBED_MARK];
        return isInlineEmbedData(embed) && embed.type === 'date'
            ? {type: 'embed', startOffset, endOffset, data: embed}
            : null;
    },
    validate: (mark) => isInlineEmbedData(mark.data) && mark.data.type === 'date',
    dataForPaste: (mark) => isInlineEmbedData(mark.data) && mark.data.type === 'date' ? mark.data as JsonValue : null,
    plainText({mark}) {
        return plainTextForInlineEmbed(
            isInlineEmbedData(mark.data) ? mark.data : null,
            inlineEmbedPlugins,
            {ambientMarks: {}},
        );
    },
    renderHtml({mark, escapeAttribute, escapeHtml}) {
        if (!isInlineEmbedData(mark.data)) return null;
        const plainText = plainTextForInlineEmbed(mark.data, inlineEmbedPlugins, {ambientMarks: {}});
        return `<span data-umkehr-embed-type="${escapeAttribute(mark.data.type)}">${escapeHtml(plainText)}</span>`;
    },
};

const imageClipboardResourceHook: BlockEditorClipboardResourceHook<RichBlockMeta> = {
    id: 'clipboard:resource:image-attachments',
    collect({fragments, attachments}) {
        const attachmentIds = imageAttachmentIdsForFragments(fragments);
        const copiedAttachments = (attachments ?? [])
            .filter(isSerializedImageAttachment)
            .filter((attachment) => attachmentIds.has(attachment.id));
        return copiedAttachments.length ? {attachments: copiedAttachments} : null;
    },
    filter({payload, fragments}) {
        const attachmentIds = imageAttachmentIdsForFragments(fragments);
        const attachments = payload.attachments?.filter((attachment) => attachmentIds.has(attachment.id));
        return attachments?.length ? {attachments} : {attachments: undefined};
    },
    paste({payload}) {
        return payload.attachments?.length ? {attachments: payload.attachments} : null;
    },
};

const tableClipboardSelectionHook: BlockEditorClipboardSelectionHook<RichBlockMeta> = {
    id: 'clipboard:selection:table-cells',
    selectionType: 'table-cells',
    sourceSelectionType: 'table-cells',
    selectedBlockIds({state, selection, registry}) {
        return selectedBlockIdsFromRegistry(registry, state, selection);
    },
    serialize({state, selection}) {
        const tsv = tableSelectionToTsv(state, selection);
        return tsv ? {tsv} : null;
    },
};

export const parseBlockRichTextClipboardPayload = (value: string): RichClipboardPayload | null => {
    if (!value || value.trimStart()[0] !== '{') return null;
    let parsed: unknown;
    try {
        parsed = JSON.parse(value);
    } catch {
        return null;
    }

    if (!isRecord(parsed)) return null;
    if (parsed.version !== 1) return null;
    if (typeof parsed.plainText !== 'string') return null;
    if (typeof parsed.html !== 'string') return null;
    if (!Array.isArray(parsed.fragments)) return null;
    if (!Array.isArray(parsed.annotations)) return null;
    if (parsed.attachments !== undefined && !Array.isArray(parsed.attachments)) return null;
    if (parsed.tsv !== undefined && typeof parsed.tsv !== 'string') return null;
    if (
        parsed.sourceSelectionType !== undefined &&
        parsed.sourceSelectionType !== 'block' &&
        parsed.sourceSelectionType !== 'table-cells'
    ) {
        return null;
    }

    const fragments = parseFragments(parsed.fragments);
    if (!fragments) return null;
    const annotations = parseAnnotations(parsed.annotations);
    if (!annotations) return null;
    const attachments = parseAttachments(parsed.attachments);
    if (!attachments) return null;

    return {
        version: 1,
        plainText: parsed.plainText,
        html: parsed.html,
        fragments,
        annotations,
        ...(attachments.length ? {attachments} : {}),
        ...(parsed.tsv ? {tsv: parsed.tsv} : {}),
        ...(parsed.sourceSelectionType ? {sourceSelectionType: parsed.sourceSelectionType} : {}),
    };
};

export const htmlWithClipboardPayload = (payload: RichClipboardPayload): string =>
    `${payload.html}<!--${HTML_PAYLOAD_PREFIX}${encodeURIComponent(JSON.stringify(payload))}-->`;

export const parseBlockRichTextClipboardHtml = (value: string): RichClipboardPayload | null => {
    const commentStart = `<!--${HTML_PAYLOAD_PREFIX}`;
    const start = value.lastIndexOf(commentStart);
    if (start < 0) return null;
    const encodedStart = start + commentStart.length;
    const end = value.indexOf('-->', encodedStart);
    if (end < 0) return null;
    try {
        return parseBlockRichTextClipboardPayload(decodeURIComponent(value.slice(encodedStart, end)));
    } catch {
        return null;
    }
};

export const filterRichClipboardPayloadInlineFeatures = (
    payload: RichClipboardPayload,
    inlineFeatures: ClipboardInlineFeatureSet,
): RichClipboardPayload => {
    const plan = clipboardPlanFromFeatures(inlineFeatures);
    return filterRichClipboardPayloadForPlan(payload, plan);
};

export const filterRichClipboardPayloadBlockFeatures = (
    payload: RichClipboardPayload,
    blockFeatures: ClipboardBlockFeatureSet,
): RichClipboardPayload => {
    const plan = clipboardPlanFromFeatures(undefined, blockFeatures);
    return filterRichClipboardPayloadForPlan(payload, plan);
};

export const filterRichClipboardPayloadForPlan = (
    payload: RichClipboardPayload,
    plan: BlockEditorClipboardPlan,
): RichClipboardPayload => {
    const fragments = payload.fragments
        .map((fragment) => filterClipboardFragmentForPlan(fragment, plan))
        .filter((fragment) => clipboardFragmentIncluded(fragment, plan));
    const annotations = plan.markHooksByType.has('annotation')
        ? payload.annotations.map((annotation) => ({
              ...annotation,
              bodyBlocks: annotation.bodyBlocks
                  .map((fragment) => filterClipboardFragmentForPlan(fragment, plan))
                  .filter((fragment) => clipboardFragmentIncluded(fragment, plan)),
          }))
        : [];
    const filtered: RichClipboardPayload = {
        ...payload,
        fragments,
        annotations,
        plainText: fragments.map((fragment) => fragmentToPlainText(fragment, plan)).join('\n'),
        html: fragmentsToHtml(fragments, plan),
    };
    return {...filtered, ...clipboardResourcePayloadForFilter(plan, filtered, fragments)};
};

export const serializeSelectionToClipboardPayload = (
    state: CachedState<RichBlockMeta>,
    selection: RetainedSelectionSet,
    attachments: SerializedImageAttachment[] = [],
    inlineFeatures?: ClipboardInlineFeatureSet,
    blockFeatures?: ClipboardBlockFeatureSet,
    registry?: Pick<BlockEditorRegistry<RichBlockMeta>, 'selectionPlugins'> &
        Partial<Pick<BlockEditorRegistry<RichBlockMeta>, 'commands' | 'clipboard'>>,
): RichClipboardPayload | null => {
    const plan = registry?.clipboard
        ? clipboardPlanFromRegistry(registry as Pick<BlockEditorRegistry<RichBlockMeta>, 'clipboard'>)
        : clipboardPlanFromFeatures(inlineFeatures, blockFeatures, registry?.commands?.has('table:clipboard') ?? true);
    const formatted = materializeFormattedBlocks(state, annotationMarkBehavior);
    const formattedById = new Map(formatted.map((block) => [block.id, block]));
    const initialResolved = resolveSelectionSet(state, selection);
    const hasBlockLevelSelection = initialResolved.entries.some(
        (entry) =>
            entry.selection.type === 'block' ||
            Boolean(clipboardSelectionHookForSelection(plan, entry.selection)),
    );
    const sourceSelectionType = clipboardSourceSelectionType(initialResolved.entries, plan);
    const merged = hasBlockLevelSelection ? selection.entries : mergeOverlappingRanges(state, selection);
    const resolved = resolveSelectionSet(state, {primaryId: selection.primaryId, entries: merged});
    const fragments: ClipboardFragment[] = [];
    const refs: ClipboardAnnotationRef[] = [];
    const includedBlockIds = new Set<string>();
    let tsv: string | null = null;

    for (const entry of resolved.entries) {
        const selectionHook = clipboardSelectionHookForSelection(plan, entry.selection);
        if (entry.selection.type === 'block' || selectionHook) {
            for (const blockId of clipboardBlockIdsForBlockLevelSelection(state, entry.selection, registry, selectionHook)) {
                if (includedBlockIds.has(blockId)) continue;
                const block = formattedById.get(blockId);
                if (!block) continue;
                const built = fragmentForRange(
                    block,
                    0,
                    formattedRunsTextLength(block.runs),
                    plan,
                );
                built.fragment.sourceBlockId = block.id;
                fragments.push(built.fragment);
                refs.push(...built.annotationRefs);
                includedBlockIds.add(block.id);
            }
            if (selectionHook && entry.id === resolved.primaryId) {
                tsv = selectionHook.serialize?.({state, selection: entry.selection})?.tsv ?? null;
            }
            continue;
        }
        for (const segment of normalizeSelectionSegments(state, entry.selection)) {
            const block = formattedById.get(segment.blockId);
            if (!block) continue;
            const built = fragmentForRange(
                block,
                segment.startOffset,
                segment.endOffset,
                plan,
            );
            if (!clipboardFragmentIncluded(built.fragment, plan)) continue;
            fragments.push(built.fragment);
            refs.push(...built.annotationRefs);
            includedBlockIds.add(block.id);
        }
        for (const blockId of emptyImageBlockIdsForSelection(state, entry.selection, plan)) {
            if (includedBlockIds.has(blockId)) continue;
            const block = formattedById.get(blockId);
            if (!block) continue;
            const built = fragmentForRange(block, 0, 0, plan);
            fragments.push(built.fragment);
            refs.push(...built.annotationRefs);
            includedBlockIds.add(block.id);
        }
    }

    if (!fragments.length) return null;

    const annotations = collectAnnotations(state, refs, plan);
    const plainText = fragments.map((fragment) => fragmentToPlainText(fragment, plan)).join('\n');
    const html = fragmentsToHtml(fragments, plan);
    const payload: RichClipboardPayload = {
        version: 1,
        plainText,
        html,
        fragments,
        annotations,
        ...clipboardResourcePayloadForCopy(plan, state, fragments, attachments),
        ...(tsv ? {tsv} : {}),
        ...(sourceSelectionType ? {sourceSelectionType} : {}),
    };
    return filterRichClipboardPayloadForPlan(payload, plan);
};

const filterClipboardFragmentForPlan = (
    fragment: ClipboardFragment,
    plan: BlockEditorClipboardPlan,
): ClipboardFragment => {
    const marks = fragment.marks.filter((mark) => clipboardMarkEnabled(mark, plan));
    if (clipboardBlockMetaEnabled(fragment.meta, plan)) return {...fragment, marks};
    return {
        ...fragment,
        marks,
        meta: {type: 'paragraph', ts: fragment.meta.ts},
    };
};

const clipboardBlockMetaEnabled = (
    meta: RichBlockMeta,
    plan: BlockEditorClipboardPlan,
): boolean => meta.type === 'paragraph' || plan.blockHooksByType.has(meta.type);

const clipboardFragmentIncluded = (fragment: ClipboardFragment, plan: BlockEditorClipboardPlan): boolean =>
    Boolean(
        fragment.text ||
            fragment.marks.length ||
            plan.blockHooksByType.get(fragment.meta.type)?.preserveEmpty,
    );

const clipboardSourceSelectionType = (
    entries: ReturnType<typeof resolveSelectionSet>['entries'],
    plan: BlockEditorClipboardPlan,
): RichClipboardPayload['sourceSelectionType'] | undefined => {
    if (entries.some((entry) => entry.selection.type === 'block')) return 'block';
    for (const entry of entries) {
        const hook = clipboardSelectionHookForSelection(plan, entry.selection);
        if (hook?.sourceSelectionType) return hook.sourceSelectionType;
    }
    return undefined;
};

export const blockLinkHrefForClipboardPayload = (
    state: CachedState<RichBlockMeta>,
    payload: RichClipboardPayload,
): string | null => {
    if (payload.sourceSelectionType !== 'block' && payload.sourceSelectionType !== 'table-cells') {
        return null;
    }
    const sourceBlockId = payload.fragments.find((fragment) => fragment.sourceBlockId)?.sourceBlockId;
    if (!sourceBlockId) return null;
    const block = state.state.blocks[sourceBlockId];
    if (!block || isDeleted(block)) return null;
    return blockLinkHrefForBlockId(sourceBlockId);
};

export const blockDomIdForBlockId = (blockId: string): string => `block-${blockId}`;

export const blockLinkHrefForBlockId = (blockId: string): string => `#${blockDomIdForBlockId(blockId)}`;

export const blockIdFromBlockLinkHref = (href: string): string | null => {
    const prefix = `#${blockDomIdForBlockId('')}`;
    if (!href.startsWith(prefix)) return null;
    const blockId = href.slice(prefix.length);
    return blockId ? blockId : null;
};

const clipboardBlockIdsForBlockLevelSelection = (
    state: CachedState<RichBlockMeta>,
    selection: EditorSelection,
    registry: (Pick<BlockEditorRegistry<RichBlockMeta>, 'selectionPlugins'> &
        Partial<Pick<BlockEditorRegistry<RichBlockMeta>, 'clipboard'>>) | undefined,
    selectionHook?: BlockEditorClipboardSelectionHook<RichBlockMeta>,
): string[] => {
    if (selectionHook?.selectedBlockIds && registry?.selectionPlugins) {
        return [...selectionHook.selectedBlockIds({
            state,
            selection,
            registry: registry as BlockEditorRegistry<RichBlockMeta>,
        })];
    }
    if (selection.type !== 'block') {
        return registry
            ? selectedBlockIdsFromRegistry(registry, state, selection)
            : selectedBlockIdsForSelection(state, selection);
    }
    return selectedTopLevelBlockIdsForSelection(state, selection).flatMap((blockId) =>
        visibleSubtreeBlockIds(state, blockId),
    );
};

const clipboardSelectionHookForSelection = (
    plan: BlockEditorClipboardPlan,
    selection: EditorSelection,
): BlockEditorClipboardSelectionHook<RichBlockMeta> | undefined => plan.selectionHooksByType.get(selection.type);

const clipboardResourcePayloadForCopy = (
    plan: BlockEditorClipboardPlan,
    state: CachedState<RichBlockMeta>,
    fragments: readonly ClipboardFragment[],
    attachments: readonly SerializedImageAttachment[],
): Partial<Pick<RichClipboardPayload, 'attachments'>> => {
    const result: Partial<Pick<RichClipboardPayload, 'attachments'>> = {};
    for (const hook of plan.resourceHooks) {
        Object.assign(result, hook.collect?.({state, fragments, attachments}) ?? {});
    }
    return result.attachments?.length ? result : {};
};

const clipboardResourcePayloadForFilter = (
    plan: BlockEditorClipboardPlan,
    payload: RichClipboardPayload,
    fragments: readonly ClipboardFragment[],
): Partial<Pick<RichClipboardPayload, 'attachments'>> => {
    const result: Partial<Pick<RichClipboardPayload, 'attachments'>> = {attachments: undefined};
    for (const hook of plan.resourceHooks) {
        Object.assign(result, hook.filter?.({payload, fragments}) ?? {});
    }
    return result.attachments?.length ? result : {attachments: undefined};
};

export const serializedAttachmentsForClipboardPaste = (
    payload: RichClipboardPayload,
    plan: BlockEditorClipboardPlan,
): SerializedImageAttachment[] => {
    const attachments: SerializedImageAttachment[] = [];
    for (const hook of plan.resourceHooks) {
        const resourcePayload = hook.paste?.({payload});
        if (resourcePayload?.attachments) attachments.push(...resourcePayload.attachments);
    }
    return attachments;
};

const imageAttachmentIdsForFragments = (fragments: readonly ClipboardFragment[]): Set<string> =>
    new Set(
        fragments
            .map((fragment) =>
                fragment.meta.type === 'image' ? fragment.meta.attachmentId : null,
            )
            .filter((id): id is string => Boolean(id)),
    );

const tableSelectionToTsv = (
    state: CachedState<RichBlockMeta>,
    selection: EditorSelection,
): string | null => {
    const rectangle = tableCellRectangleForSelection(state, selection);
    if (!rectangle) return null;
    const rows = tableRowsForSelection(state, rectangle.tableId);
    const lines: string[] = [];
    for (let rowIndex = rectangle.startRowIndex; rowIndex <= rectangle.endRowIndex; rowIndex++) {
        const rowId = rows[rowIndex];
        if (!rowId) continue;
        const cells = tableCellsForSelection(state, rowId);
        const values: string[] = [];
        for (
            let columnIndex = rectangle.startColumnIndex;
            columnIndex <= rectangle.endColumnIndex;
            columnIndex++
        ) {
            const cellId = cells[columnIndex];
            values.push(tsvCell(cellId ? blockContents(state, cellId) : ''));
        }
        lines.push(values.join('\t'));
    }
    return lines.length ? lines.join('\n') : null;
};

const tsvCell = (value: string): string => {
    if (!/[\t\n"]/.test(value)) return value;
    return `"${value.replace(/"/g, '""')}"`;
};

const emptyImageBlockIdsForSelection = (
    state: CachedState<RichBlockMeta>,
    selection: EditorSelection,
    plan: BlockEditorClipboardPlan,
): string[] => {
    if (!plan.blockHooksByType.get('image')?.preserveEmpty) return [];
    if (selection.type !== 'range') return [];
    const blocks = editableBlockIds(state);
    const anchorIndex = blocks.indexOf(selection.anchor.blockId);
    const focusIndex = blocks.indexOf(selection.focus.blockId);
    if (anchorIndex < 0 || focusIndex < 0) return [];
    const start = Math.min(anchorIndex, focusIndex);
    const end = Math.max(anchorIndex, focusIndex);
    return blocks.slice(start, end + 1).filter((blockId) => {
        const block = state.state.blocks[blockId];
        return (
            block?.meta.type === 'image' &&
            orderedCharIdsForBlock(state, blockId, {visibleOnly: true}).length === 0
        );
    });
};

const parseAnnotations = (value: unknown[]): ClipboardAnnotation[] | null => {
    const result: ClipboardAnnotation[] = [];
    const seen = new Set<string>();
    for (const item of value) {
        if (!isRecord(item)) return null;
        if (typeof item.originalId !== 'string' || !item.originalId) return null;
        if (!PRESENTATIONS.has(item.presentation as AnnotationPresentation)) return null;
        if (item.resolved !== undefined && typeof item.resolved !== 'boolean') return null;
        if (!Array.isArray(item.bodyBlocks)) return null;
        if (seen.has(item.originalId)) return null;
        const bodyBlocks = parseFragments(item.bodyBlocks);
        if (!bodyBlocks) return null;
        seen.add(item.originalId);
        result.push({
            originalId: item.originalId,
            presentation: item.presentation as AnnotationPresentation,
            ...(item.resolved === undefined ? {} : {resolved: item.resolved}),
            bodyBlocks,
        });
    }
    return result;
};

const parseAttachments = (value: unknown): SerializedImageAttachment[] | null => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) return null;
    const result: SerializedImageAttachment[] = [];
    const seen = new Set<string>();
    for (const item of value) {
        if (!isSerializedImageAttachment(item) || seen.has(item.id)) return null;
        seen.add(item.id);
        result.push(item);
    }
    return result;
};

const collectAnnotations = (
    state: CachedState<RichBlockMeta>,
    initialRefs: ClipboardAnnotationRef[],
    plan: BlockEditorClipboardPlan,
): ClipboardAnnotation[] => {
    if (!plan.markHooksByType.has('annotation')) return [];
    const formattedBodies = materializeFormattedBlocks(state, richTextVirtualParents(state));
    const formattedById = new Map(formattedBodies.map((block) => [block.id, block]));
    const byId = new Map<string, ClipboardAnnotationRef>();
    const queue: ClipboardAnnotationRef[] = [];
    const result: ClipboardAnnotation[] = [];
    const visited = new Set<string>();

    const enqueue = (ref: ClipboardAnnotationRef) => {
        const existing = byId.get(ref.originalId);
        if (!existing) {
            byId.set(ref.originalId, ref);
            queue.push(ref);
        } else if (ref.resolved && !existing.resolved) {
            byId.set(ref.originalId, ref);
        }
    };
    initialRefs.forEach(enqueue);

    while (queue.length) {
        const ref = queue.shift();
        if (!ref || visited.has(ref.originalId)) continue;
        visited.add(ref.originalId);
        const bodyBlocks = bodyFragmentsForAnnotation(state, formattedById, ref, plan);
        result.push({
            originalId: ref.originalId,
            presentation: ref.presentation,
            ...(ref.resolved ? {resolved: true} : {}),
            bodyBlocks: bodyBlocks.map((item) => item.fragment),
        });
        for (const body of bodyBlocks) {
            body.annotationRefs.forEach(enqueue);
        }
    }

    return result;
};

const bodyFragmentsForAnnotation = (
    state: CachedState<RichBlockMeta>,
    formattedById: Map<string, FormattedBlock<RichBlockMeta>>,
    ref: ClipboardAnnotationRef,
    plan: BlockEditorClipboardPlan,
): FragmentBuildResult[] => {
    const id = parseLamportStringOrNull(ref.originalId);
    if (!id) return [];
    return annotationBodyBlockIds(state, id)
        .map((blockId) => formattedById.get(blockId))
        .filter((block): block is FormattedBlock<RichBlockMeta> => Boolean(block))
        .map((block) => fragmentForRange(block, 0, formattedRunsTextLength(block.runs), plan))
        .filter((result) => result.fragment.text || result.fragment.marks.length || result.fragment.meta);
};

const fragmentForRange = (
    block: FormattedBlock<RichBlockMeta>,
    startOffset: number,
    endOffset: number,
    plan: BlockEditorClipboardPlan,
): FragmentBuildResult => {
    const chars: string[] = [];
    const marks: ClipboardMarkRange[] = [];
    const annotationRefs: ClipboardAnnotationRef[] = [];

    for (const run of runsWithOffsets(block.runs)) {
        const start = Math.max(startOffset, run.startOffset);
        const end = Math.min(endOffset, run.endOffset);
        if (start >= end) continue;

        const localStart = chars.length;
        const runChars = segmentText(run.run.text);
        chars.push(...runChars.slice(start - run.startOffset, end - run.startOffset));
        const localEnd = chars.length;
        appendRunMarks(marks, annotationRefs, run.run, localStart, localEnd, plan);
    }

    const style = documentStyleFromBlockStyle(block.block.style);
    return {
        fragment: {
            text: chars.join(''),
            meta: block.block.meta,
            ...(blockStyleHasDocumentValues(style) ? {style} : {}),
            marks: mergeAdjacentMarks(marks),
        },
        annotationRefs,
    };
};

const appendRunMarks = (
    marks: ClipboardMarkRange[],
    annotationRefs: ClipboardAnnotationRef[],
    run: FormattedRun,
    startOffset: number,
    endOffset: number,
    plan: BlockEditorClipboardPlan,
) => {
    if (startOffset >= endOffset) return;
    for (const hook of plan.markHooks) {
        const serialized = hook.serialize?.({run, startOffset, endOffset});
        const serializedMarks = Array.isArray(serialized) ? serialized : serialized ? [serialized] : [];
        for (const mark of serializedMarks) {
            if (!clipboardMarkEnabled(mark, plan)) continue;
            marks.push(mark);
            if (mark.type === 'annotation' && isClipboardAnnotationRef(mark.data)) {
                annotationRefs.push(mark.data);
            }
        }
    }
};

const mergeAdjacentMarks = (marks: ClipboardMarkRange[]): ClipboardMarkRange[] => {
    const result: ClipboardMarkRange[] = [];
    for (const mark of marks) {
        const last = result[result.length - 1];
        if (
            last &&
            last.type === mark.type &&
            last.endOffset === mark.startOffset &&
            deepEqualJson(last.data, mark.data)
        ) {
            last.endOffset = mark.endOffset;
        } else {
            result.push({...mark});
        }
    }
    return result;
};

export const fragmentsToHtml = (
    fragments: ClipboardFragment[],
    plan: BlockEditorClipboardPlan = clipboardPlanFromFeatures(),
): string => fragments.map((fragment) => fragmentToHtml(fragment, plan)).join('');

const fragmentToHtml = (fragment: ClipboardFragment, plan: BlockEditorClipboardPlan): string => {
    const boundaries = new Set<number>([0, segmentText(fragment.text).length]);
    const blockHook = plan.blockHooksByType.get(fragment.meta.type);
    const htmlDecorations = blockHook?.htmlDecorations?.({fragment}) ?? [];
    for (const mark of fragment.marks) {
        boundaries.add(mark.startOffset);
        boundaries.add(mark.endOffset);
    }
    for (const decoration of htmlDecorations) {
        boundaries.add(decoration.startOffset);
        boundaries.add(decoration.endOffset);
    }
    const offsets = [...boundaries].sort((a, b) => a - b);
    const chars = segmentText(fragment.text);
    let inner = '';
    for (let index = 0; index < offsets.length - 1; index++) {
        const start = offsets[index];
        const end = offsets[index + 1];
        if (start === undefined || end === undefined || start >= end) continue;
        const active = fragment.marks.filter((mark) => mark.startOffset <= start && mark.endOffset >= end);
        const activeDecorations = htmlDecorations
            .filter((decoration) => decoration.startOffset <= start && decoration.endOffset >= end);
        inner += wrapHtmlText(chars.slice(start, end).join(''), active, activeDecorations, plan, blockHook);
    }
    const tag = blockHook?.htmlTag?.({fragment}) ?? 'p';
    const style = fragment.style ? styleAttributeForDocumentStyle(fragment.style) : '';
    const attrs = ` data-umkehr-block-type="${escapeAttribute(fragment.meta.type)}"${style ? ` style="${escapeAttribute(style)}"` : ''}`;
    const rendered = blockHook?.renderHtml?.({
        fragment,
        innerHtml: inner,
        attributes: attrs,
        escapeHtml,
        escapeAttribute,
    });
    if (rendered) return rendered;
    return `<${tag}${attrs}>${inner || '<br>'}</${tag}>`;
};

const fragmentToPlainText = (fragment: ClipboardFragment, plan: BlockEditorClipboardPlan): string => {
    const chars = segmentText(fragment.text);
    let result = '';
    for (let offset = 0; offset < chars.length; offset++) {
        if (chars[offset] === INLINE_EMBED_TEXT) {
            const embed = fragment.marks.find(
                (mark) =>
                    mark.type === 'embed' &&
                    mark.startOffset <= offset &&
                    mark.endOffset > offset &&
                    isInlineEmbedData(mark.data),
            );
            const hookText = embed
                ? clipboardMarkHooksForMark(plan, embed)
                      .map((hook) => hook.plainText?.({mark: embed, text: chars[offset] ?? ''}))
                      .find((text): text is string => typeof text === 'string')
                : null;
            result += hookText ?? chars[offset];
        } else {
            result += chars[offset];
        }
    }
    return result;
};

const wrapHtmlText = (
    text: string,
    marks: ClipboardMarkRange[],
    decorations: readonly BlockEditorClipboardHtmlDecoration[],
    plan: BlockEditorClipboardPlan,
    blockHook?: BlockEditorClipboardBlockHook<RichBlockMeta>,
): string => {
    const embed = marks.find((mark) => mark.type === 'embed' && isInlineEmbedData(mark.data));
    if (text === INLINE_EMBED_TEXT) {
        if (!embed) return escapeHtml(text);
        const rendered = clipboardMarkHooksForMark(plan, embed)
            .map((hook) => {
                const plainText = hook.plainText?.({mark: embed, text}) ?? text;
                return hook.renderHtml?.({mark: embed, plainText, escapeHtml, escapeAttribute});
            })
            .find((html): html is string => typeof html === 'string');
        return rendered ?? escapeHtml(text);
    }
    let result = escapeHtml(text);
    for (const mark of sortedHtmlMarks(marks, plan)) {
        const wrapped = clipboardMarkHooksForMark(plan, mark)
            .map((hook) => hook.wrapHtml?.({html: result, mark, escapeHtml, escapeAttribute}))
            .find((html): html is string => typeof html === 'string');
        result = wrapped ?? result;
    }
    for (const decoration of decorations) {
        result = blockHook?.wrapHtmlDecoration?.({html: result, decoration, marks, escapeHtml, escapeAttribute}) ?? result;
    }
    return result;
};

const sortedHtmlMarks = (marks: ClipboardMarkRange[], plan: BlockEditorClipboardPlan): ClipboardMarkRange[] =>
    marks.slice().sort((a, b) => markHtmlRank(a, plan) - markHtmlRank(b, plan));

const markHtmlRank = (mark: ClipboardMarkRange, plan: BlockEditorClipboardPlan): number =>
    clipboardMarkHooksForMark(plan, mark)[0]?.order ?? htmlMarkRank(mark.type);

function htmlMarkRank(type: ClipboardInlineMarkType): number {
    switch (type) {
        case 'annotation':
            return 0;
        case 'embed':
            return 1;
        case 'link':
            return 2;
        case 'math':
            return 3;
        case 'strikethrough':
            return 4;
        case 'underline':
            return 5;
        case 'italic':
            return 6;
        case 'bold':
            return 7;
    }
}

const styleAttributeForDocumentStyle = (style: RichBlockDocumentStyle): string => {
    const declarations: string[] = [];
    if (style.color) declarations.push(`color: ${style.color}`);
    if (style['background-color']) declarations.push(`background-color: ${style['background-color']}`);
    if (style['font-size']) declarations.push(`font-size: ${cssFontSizeForDocumentSize(style['font-size'])}`);
    if (style.padding) declarations.push(`padding: ${cssPaddingForDocumentSize(style.padding)}`);
    return declarations.join('; ');
};

const cssFontSizeForDocumentSize = (size: NonNullable<RichBlockDocumentStyle['font-size']>): string => {
    switch (size) {
        case 'xsmall':
            return '0.85em';
        case 'small':
            return '0.93em';
        case 'normal':
            return '1em';
        case 'large':
            return '1.15em';
        case 'xlarge':
            return '1.35em';
        default:
            return '1em';
    }
};

const cssPaddingForDocumentSize = (size: NonNullable<RichBlockDocumentStyle['padding']>): string => {
    switch (size) {
        case 'xsmall':
            return '2px 4px';
        case 'small':
            return '4px 8px';
        case 'normal':
            return '8px 12px';
        case 'large':
            return '12px 16px';
        case 'xlarge':
            return '18px 22px';
        default:
            return '8px 12px';
    }
};

const runsWithOffsets = (runs: FormattedRun[]) => {
    let offset = 0;
    return runs.map((run) => {
        const length = segmentText(run.text).length;
        const result = {run, startOffset: offset, endOffset: offset + length};
        offset += length;
        return result;
    });
};

const formattedRunsTextLength = (runs: FormattedRun[]): number =>
    runs.reduce((length, run) => length + segmentText(run.text).length, 0);

const isAnnotationMarkData = (value: unknown): value is AnnotationMarkData =>
    isRecord(value) &&
    Array.isArray(value.id) &&
    PRESENTATIONS.has(value.presentation as AnnotationPresentation) &&
    (value.resolved === undefined || typeof value.resolved === 'boolean');

const parseLamportStringOrNull = (value: string): Lamport | null => {
    const match = /^(\d+)-(.+)$/.exec(value);
    if (!match || match[1] === undefined || match[2] === undefined) return null;
    return [Number(match[1]), match[2]];
};

const deepEqualJson = (one: unknown, two: unknown): boolean => JSON.stringify(one) === JSON.stringify(two);

const escapeHtml = (value: string): string =>
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

const escapeAttribute = (value: string): string =>
    escapeHtml(value)
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const parseFragments = (value: unknown[]): ClipboardFragment[] | null => {
    const result: ClipboardFragment[] = [];
    for (const item of value) {
        if (!isRecord(item)) return null;
        if (typeof item.text !== 'string') return null;
        if (!isRichBlockMeta(item.meta)) return null;
        const style = parseDocumentStyle(item.style);
        if (!style) return null;
        if (!Array.isArray(item.marks)) return null;
        const marks = parseMarks(item.marks, segmentText(item.text).length);
        if (!marks) return null;
        if (item.sourceBlockId !== undefined && (typeof item.sourceBlockId !== 'string' || !item.sourceBlockId)) {
            return null;
        }
        result.push({
            text: item.text,
            meta: item.meta,
            ...(blockStyleHasDocumentValues(style) ? {style} : {}),
            marks,
            ...(typeof item.sourceBlockId === 'string' && item.sourceBlockId ? {sourceBlockId: item.sourceBlockId} : {}),
        });
    }
    return result;
};

const CLIPBOARD_STYLE_ATTRIBUTES = new Set<RichBlockStyleAttribute>(['background-color', 'color', 'font-size', 'padding']);

const parseDocumentStyle = (value: unknown): RichBlockDocumentStyle | null => {
    if (value === undefined) return {};
    if (!isRecord(value)) return null;
    const style: RichBlockDocumentStyle = {};
    for (const [key, raw] of Object.entries(value)) {
        if (!CLIPBOARD_STYLE_ATTRIBUTES.has(key as RichBlockStyleAttribute)) return null;
        const attribute = key as RichBlockStyleAttribute;
        const normalized = normalizeRichBlockStyleValue(attribute, raw);
        if (normalized === undefined) return null;
        style[attribute] = normalized;
    }
    return style;
};

const parseMarks = (value: unknown[], textLength: number): ClipboardMarkRange[] | null => {
    const result: ClipboardMarkRange[] = [];
    for (const item of value) {
        if (!isRecord(item)) return null;
        if (!INLINE_MARK_TYPES.has(item.type as ClipboardInlineMarkType)) return null;
        if (!Number.isInteger(item.startOffset) || !Number.isInteger(item.endOffset)) return null;
        const startOffset = item.startOffset as number;
        const endOffset = item.endOffset as number;
        if (startOffset < 0 || endOffset <= startOffset || endOffset > textLength) {
            return null;
        }
        if (item.type === 'link' && typeof item.data !== 'string') return null;
        if (item.type === 'annotation' && !isClipboardAnnotationRef(item.data)) return null;
        if (item.type === 'embed' && !isInlineEmbedData(item.data)) return null;
        if (item.type === 'math' && item.data !== undefined && !isClipboardMathData(item.data)) return null;
        if (
            item.type !== 'link' &&
            item.type !== 'annotation' &&
            item.type !== 'embed' &&
            item.type !== 'math' &&
            item.data !== undefined &&
            item.data !== true
        ) {
            return null;
        }
        result.push({
            type: item.type as ClipboardInlineMarkType,
            startOffset,
            endOffset,
            ...(item.data === undefined ? {} : {data: item.data}),
        });
    }
    return result;
};

export type ClipboardAnnotationRef = {
    originalId: string;
    presentation: AnnotationPresentation;
    resolved?: boolean;
};

export const isClipboardAnnotationRef = (value: unknown): value is ClipboardAnnotationRef =>
    isRecord(value) &&
    typeof value.originalId === 'string' &&
    value.originalId.length > 0 &&
    PRESENTATIONS.has(value.presentation as AnnotationPresentation) &&
    (value.resolved === undefined || typeof value.resolved === 'boolean');

export const isClipboardMathData = (value: unknown): value is {display?: boolean} =>
    isRecord(value) &&
    (value.display === undefined || typeof value.display === 'boolean') &&
    Object.keys(value).every((key) => key === 'display');

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isRichBlockMeta = (value: unknown): value is RichBlockMeta => {
    if (!isRecord(value) || typeof value.ts !== 'string') return false;
    switch (value.type) {
        case 'paragraph':
        case 'blockquote':
        case 'recipe_ingredient':
        case 'table':
            return true;
        case 'columns':
            return value.display === 'blocks' || value.display === 'cards';
        case 'slide_deck':
            return (
                Number.isInteger(value.width) &&
                (value.width as number) > 0 &&
                Number.isInteger(value.height) &&
                (value.height as number) > 0 &&
                isSlideDeckFooterMode(value.footer)
            );
        case 'slide':
            return (
                typeof value.showTitle === 'boolean' &&
                isSlideTransition(value.transition)
            );
        case 'poll':
            return isPollMeta(value);
        case 'heading':
            return value.level === 1 || value.level === 2 || value.level === 3;
        case 'list_item':
            return value.kind === 'ordered' || value.kind === 'unordered';
        case 'todo':
            return typeof value.checked === 'boolean';
        case 'code':
            return (
                typeof value.language === 'string' &&
                (value.preview === undefined ||
                    ((value.preview === 'mermaid' || value.preview === 'vega-lite') &&
                        codePreviewKindForLanguage(value.language) === value.preview))
            );
        case 'callout':
            return value.kind === 'info' || value.kind === 'warning' || value.kind === 'error';
        case 'image':
            return (
                typeof value.attachmentId === 'string' &&
                value.attachmentId.length > 0 &&
                isImagePresentationSize(value.size)
            );
        case 'preview':
            return (
                typeof value.url === 'string' &&
                (value.url === '' || isAbsoluteHttpUrl(value.url)) &&
                (value.preview === null || isPreviewMetadata(value.preview))
            );
        default:
            return false;
    }
};

const isImagePresentationSize = (value: unknown): boolean =>
    value === 'small' || value === 'medium' || value === 'large' || value === 'original';

const isPreviewMetadata = (value: unknown): value is PreviewMetadata => {
    if (!isRecord(value)) return false;
    return (
        optionalString(value.title) &&
        optionalString(value.description) &&
        optionalString(value.siteName) &&
        optionalString(value.imageUrl) &&
        optionalString(value.resolvedUrl) &&
        optionalString(value.fetchedAt)
    );
};

const optionalString = (value: unknown): boolean => value === undefined || typeof value === 'string';

const isAbsoluteHttpUrl = (value: string): boolean => {
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        return false;
    }
};
