import type {CoreBlockMeta} from './coreBlockMeta.js';
import {isCoreBlockMeta} from './coreBlockMeta.js';
import type {CalloutBlockMeta} from './plugins/calloutsMeta.js';
import {isCalloutKind} from './plugins/calloutsMeta.js';
import type {CodeBlockMeta} from './plugins/codeMeta.js';
import {codePreviewKindForLanguage} from './plugins/codeMeta.js';
import type {ColumnsBlockMeta} from './plugins/columnsMeta.js';
import {isColumnsDisplayMode} from './plugins/columnsMeta.js';
import type {HeadingBlockMeta} from './plugins/headingsMeta.js';
import {isHeadingLevel} from './plugins/headingsMeta.js';
import type {ImageBlockMeta} from './plugins/imagesMeta.js';
import {isImagePresentationSize} from './plugins/imagesMeta.js';
import type {IngredientBlockMeta} from './plugins/ingredientsMeta.js';
import type {LinkPreviewBlockMeta} from './plugins/linkPreviewMeta.js';
import {isPreviewMetadata} from './plugins/linkPreviewMeta.js';
import type {ListItemBlockMeta} from './plugins/listsMeta.js';
import {isListItemKind} from './plugins/listsMeta.js';
import type {PollMeta} from './plugins/pollsMeta.js';
import {isPollMeta} from './plugins/pollsMeta.js';
import type {QuoteBlockMeta} from './plugins/quoteMeta.js';
import type {SlideDeckMeta, SlideMeta} from './plugins/slidesMeta.js';
import {
    isSlideDeckFooterMode,
    isSlideTransition,
} from './plugins/slidesMeta.js';
import type {TableBlockMeta} from './plugins/tableMeta.js';
import type {TodoBlockMeta} from './plugins/todosMeta.js';

export type DefaultBlockEditorMeta =
    | CoreBlockMeta
    | HeadingBlockMeta
    | ListItemBlockMeta
    | TodoBlockMeta
    | QuoteBlockMeta
    | CodeBlockMeta
    | CalloutBlockMeta
    | IngredientBlockMeta
    | TableBlockMeta
    | ColumnsBlockMeta
    | SlideDeckMeta
    | SlideMeta
    | PollMeta
    | ImageBlockMeta
    | LinkPreviewBlockMeta;

export type DefaultBlockEditorBlockType = DefaultBlockEditorMeta['type'];

export const isDefaultBlockEditorMeta = (value: unknown): value is DefaultBlockEditorMeta => {
    if (!isRecord(value) || typeof value.ts !== 'string') return false;
    if (isCoreBlockMeta(value)) return true;
    switch (value.type) {
        case 'heading':
            return isHeadingLevel(value.level);
        case 'list_item':
            return isListItemKind(value.kind);
        case 'todo':
            return typeof value.checked === 'boolean';
        case 'blockquote':
        case 'recipe_ingredient':
        case 'table':
            return true;
        case 'code':
            return (
                typeof value.language === 'string' &&
                (value.preview === undefined ||
                    ((value.preview === 'mermaid' || value.preview === 'vega-lite') &&
                        codePreviewKindForLanguage(value.language) === value.preview))
            );
        case 'callout':
            return isCalloutKind(value.kind);
        case 'columns':
            return isColumnsDisplayMode(value.display);
        case 'slide_deck':
            return (
                Number.isInteger(value.width) &&
                (value.width as number) > 0 &&
                Number.isInteger(value.height) &&
                (value.height as number) > 0 &&
                isSlideDeckFooterMode(value.footer)
            );
        case 'slide':
            return typeof value.showTitle === 'boolean' && isSlideTransition(value.transition);
        case 'poll':
            return isPollMeta(value);
        case 'image':
            return (
                typeof value.attachmentId === 'string' &&
                value.attachmentId.length > 0 &&
                isImagePresentationSize(value.size)
            );
        case 'preview':
            return typeof value.url === 'string' && (value.preview === null || isPreviewMetadata(value.preview));
        default:
            return false;
    }
};

export const isDefaultClipboardBlockEditorMeta = (value: unknown): value is DefaultBlockEditorMeta =>
    isDefaultBlockEditorMeta(value) &&
    (value.type !== 'preview' || value.url === '' || isAbsoluteHttpUrl(value.url));

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isAbsoluteHttpUrl = (value: string): boolean => {
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        return false;
    }
};
