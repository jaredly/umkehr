import type {BlockStyle} from '@umkehr/block-crdt';

export type BlockLayoutDims = {
    left: number;
    top: number;
    width?: number;
    height?: number;
};
export type BlockEditorTextStyleAttribute = 'background-color' | 'color' | 'font-size' | 'padding';
export type BlockEditorLayoutStyleAttribute = 'dims' | 'zIndex';
export type BlockEditorStyleAttribute = BlockEditorTextStyleAttribute | BlockEditorLayoutStyleAttribute;
export type BlockEditorStyleSize = 'xsmall' | 'small' | 'normal' | 'large' | 'xlarge';
export type BlockEditorDocumentStyle = Partial<Record<BlockEditorTextStyleAttribute, string | null>> & {
    dims?: BlockLayoutDims | null;
    zIndex?: number | null;
};

export type RichBlockStyleAttribute = BlockEditorStyleAttribute;
export type RichBlockTextStyleAttribute = BlockEditorTextStyleAttribute;
export type RichBlockStyleSize = BlockEditorStyleSize;
export type RichBlockDocumentStyle = BlockEditorDocumentStyle;

const BLOCK_EDITOR_STYLE_SIZE_VALUES = new Set<BlockEditorStyleSize>([
    'xsmall',
    'small',
    'normal',
    'large',
    'xlarge',
]);

export const normalizeBlockEditorStyleValue = (
    attribute: BlockEditorStyleAttribute,
    value: unknown,
): string | BlockLayoutDims | number | null | undefined => {
    if (value === null) return null;
    if (attribute === 'background-color' || attribute === 'color') {
        return typeof value === 'string' ? value : undefined;
    }
    if (attribute === 'font-size' || attribute === 'padding') {
        return typeof value === 'string' && BLOCK_EDITOR_STYLE_SIZE_VALUES.has(value as BlockEditorStyleSize)
            ? value
            : undefined;
    }
    if (attribute === 'dims') return normalizeBlockLayoutDims(value);
    if (attribute === 'zIndex') return normalizeBlockZIndex(value);
    return undefined;
};

export const blockEditorStyleValue = (
    style: BlockStyle | undefined,
    attribute: BlockEditorTextStyleAttribute,
): string | null => {
    const entry = style?.[attribute];
    const normalized = normalizeBlockEditorStyleValue(attribute, entry?.value);
    return typeof normalized === 'string' ? normalized : null;
};

export const normalizeBlockLayoutDims = (value: unknown): BlockLayoutDims | null | undefined => {
    if (value === null) return null;
    if (!isRecord(value)) return undefined;
    const left = value.left;
    const top = value.top;
    const width = value.width;
    const height = value.height;
    if (typeof left !== 'number' || !Number.isFinite(left)) return undefined;
    if (typeof top !== 'number' || !Number.isFinite(top)) return undefined;
    if (width !== undefined && (typeof width !== 'number' || !Number.isFinite(width) || width <= 0)) {
        return undefined;
    }
    if (height !== undefined && (typeof height !== 'number' || !Number.isFinite(height) || height <= 0)) {
        return undefined;
    }
    return {
        left,
        top,
        ...(width === undefined ? {} : {width}),
        ...(height === undefined ? {} : {height}),
    };
};

export const normalizeBlockZIndex = (value: unknown): number | null | undefined => {
    if (value === null) return null;
    return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value)
        ? value
        : undefined;
};

export const blockLayoutDimsValue = (style: BlockStyle | undefined): BlockLayoutDims | null => {
    const normalized = normalizeBlockLayoutDims(style?.dims?.value);
    return normalized && typeof normalized === 'object' ? normalized : null;
};

export const blockZIndexValue = (style: BlockStyle | undefined): number | null => {
    const normalized = normalizeBlockZIndex(style?.zIndex?.value);
    return typeof normalized === 'number' ? normalized : null;
};

export const documentStyleFromBlockStyle = (style: BlockStyle): BlockEditorDocumentStyle => {
    const result: BlockEditorDocumentStyle = {};
    for (const attribute of ['background-color', 'color', 'font-size', 'padding'] as const) {
        const value = normalizeBlockEditorStyleValue(attribute, style[attribute]?.value);
        if (typeof value === 'string') result[attribute] = value;
    }
    const dims = blockLayoutDimsValue(style);
    if (dims) result.dims = dims;
    const zIndex = blockZIndexValue(style);
    if (zIndex !== null) result.zIndex = zIndex;
    return result;
};

export const blockStyleHasDocumentValues = (style: BlockEditorDocumentStyle): boolean =>
    Object.values(style).some((value) => value !== undefined && value !== null);

export const normalizeRichBlockStyleValue = normalizeBlockEditorStyleValue;
export const richBlockStyleValue = blockEditorStyleValue;

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
