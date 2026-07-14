import type {HLC} from '@umkehr/block-crdt';
import {coreParagraphMeta} from './coreBlockMeta.js';
import type {DefaultBlockEditorMeta} from './defaultBlockEditorMeta.js';
import {isTableBlock} from './plugins/tableMeta.js';

export type {CoreBlockMeta} from './coreBlockMeta.js';
export {CORE_PARAGRAPH_BLOCK_TYPE, coreParagraphMeta} from './coreBlockMeta.js';
export type {
    BlockLayoutDims,
    BlockEditorDocumentStyle,
    BlockEditorStyleAttribute,
    BlockEditorStyleSize,
    BlockEditorTextStyleAttribute,
    RichBlockDocumentStyle,
    RichBlockStyleAttribute,
    RichBlockStyleSize,
    RichBlockTextStyleAttribute,
} from './blockStyle.js';
export {
    blockLayoutDimsValue,
    blockEditorStyleValue,
    blockZIndexValue,
    blockStyleHasDocumentValues,
    documentStyleFromBlockStyle,
    normalizeBlockLayoutDims,
    normalizeBlockEditorStyleValue,
    normalizeBlockZIndex,
    normalizeRichBlockStyleValue,
    richBlockStyleValue,
} from './blockStyle.js';
export type {DefaultBlockEditorBlockType, DefaultBlockEditorMeta} from './defaultBlockEditorMeta.js';
export {isDefaultBlockEditorMeta, isDefaultClipboardBlockEditorMeta} from './defaultBlockEditorMeta.js';
export type {CalloutBlockMeta, CalloutKind} from './plugins/calloutsMeta.js';
export {isCalloutKind} from './plugins/calloutsMeta.js';
export type {CodeBlockMeta, CodePreviewKind} from './plugins/codeMeta.js';
export {
    CODE_PREVIEW_LANGUAGES,
    codeMetaWithPreviewForLanguage,
    codePreviewKindForLanguage,
    isPreviewableCodeMeta,
} from './plugins/codeMeta.js';
export type {ColumnsBlockMeta, ColumnsDisplayMode} from './plugins/columnsMeta.js';
export {columnsMeta, isColumnsBlock, isColumnsDisplayMode} from './plugins/columnsMeta.js';
export type {HeadingBlockMeta} from './plugins/headingsMeta.js';
export {isHeadingLevel} from './plugins/headingsMeta.js';
export type {ImageBlockMeta, ImagePresentationSize} from './plugins/imagesMeta.js';
export {isImagePresentationSize} from './plugins/imagesMeta.js';
export type {IngredientBlockMeta} from './plugins/ingredientsMeta.js';
export type {LinkPreviewBlockMeta, PreviewMetadata} from './plugins/linkPreviewMeta.js';
export {isPreviewMetadata} from './plugins/linkPreviewMeta.js';
export type {ListItemBlockMeta, ListItemKind} from './plugins/listsMeta.js';
export {isListItemKind} from './plugins/listsMeta.js';
export type {
    PollChoiceMode,
    PollDisplayMode,
    PollKind,
    PollMeta,
    PollRatingPresentation,
    PollVote,
} from './plugins/pollsMeta.js';
export {defaultRatingPollMeta} from './plugins/pollsMeta.js';
export type {QuoteBlockMeta} from './plugins/quoteMeta.js';
export type {SlideDeckFooterMode, SlideDeckMeta, SlideMeta, SlideTransition} from './plugins/slidesMeta.js';
export {
    defaultSlideDeckMeta,
    defaultSlideMeta,
    isSlideBlock,
    isSlideDeckBlock,
    isSlideDeckFooterMode,
    isSlideHexColor,
    isSlideTransition,
    MAX_SLIDE_DECK_ASPECT_RATIO,
    MIN_SLIDE_DECK_ASPECT_RATIO,
    normalizeSlideDeckSize,
    normalizeSlideHexColor,
    slideDeckAspectRatioIsValid,
} from './plugins/slidesMeta.js';
export type {TableBlockMeta} from './plugins/tableMeta.js';
export {isTableBlock, tableVirtualParentsForBlock} from './plugins/tableMeta.js';
export type {TodoBlockMeta} from './plugins/todosMeta.js';

export type RichBlockMeta = DefaultBlockEditorMeta;
export type RichBlockType = DefaultBlockEditorMeta['type'];

export const paragraphMeta = (ts: HLC): RichBlockMeta => coreParagraphMeta(ts);

export const sameTypeWithTs = (meta: RichBlockMeta, ts: HLC): RichBlockMeta => ({...meta, ts});

export const isCellBlock = (meta: RichBlockMeta): boolean => !isTableBlock(meta);

export const isEditableBlock = (_meta: RichBlockMeta): boolean => true;

export const isWholeSubtreeStyledBlock = (meta: RichBlockMeta): boolean =>
    meta.type === 'blockquote' || meta.type === 'callout';
