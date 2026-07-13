import type {BlockStyle} from '../block-crdt/types.js';

export type BlockEditorStyleAttribute = 'background-color' | 'color' | 'font-size' | 'padding';
export type BlockEditorStyleSize = 'xsmall' | 'small' | 'normal' | 'large' | 'xlarge';
export type BlockEditorDocumentStyle = Partial<Record<BlockEditorStyleAttribute, string | null>>;

export type RichBlockStyleAttribute = BlockEditorStyleAttribute;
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
): string | null | undefined => {
    if (value === null) return null;
    if (attribute === 'background-color' || attribute === 'color') {
        return typeof value === 'string' ? value : undefined;
    }
    if (attribute === 'font-size' || attribute === 'padding') {
        return typeof value === 'string' && BLOCK_EDITOR_STYLE_SIZE_VALUES.has(value as BlockEditorStyleSize)
            ? value
            : undefined;
    }
    return undefined;
};

export const blockEditorStyleValue = (
    style: BlockStyle | undefined,
    attribute: BlockEditorStyleAttribute,
): string | null => {
    const entry = style?.[attribute];
    const normalized = normalizeBlockEditorStyleValue(attribute, entry?.value);
    return normalized === undefined ? null : normalized;
};

export const documentStyleFromBlockStyle = (style: BlockStyle): BlockEditorDocumentStyle => {
    const result: BlockEditorDocumentStyle = {};
    for (const attribute of ['background-color', 'color', 'font-size', 'padding'] as const) {
        const value = normalizeBlockEditorStyleValue(attribute, style[attribute]?.value);
        if (value !== undefined && value !== null) result[attribute] = value;
    }
    return result;
};

export const blockStyleHasDocumentValues = (style: BlockEditorDocumentStyle): boolean =>
    Object.values(style).some((value) => value !== undefined && value !== null);

export const normalizeRichBlockStyleValue = normalizeBlockEditorStyleValue;
export const richBlockStyleValue = blockEditorStyleValue;
