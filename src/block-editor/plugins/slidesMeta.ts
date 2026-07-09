import type {HLC} from '../../block-crdt/types.js';

export type SlideTransition = 'none' | 'fade' | 'slide';

export type SlideDeckFooterMode =
    | 'none'
    | 'deck-title'
    | 'slide-number'
    | 'deck-title-and-slide-number';

export type SlideDeckMeta = {
    type: 'slide_deck';
    width: number;
    height: number;
    footer: SlideDeckFooterMode;
    ts: HLC;
};

export type SlideMeta = {
    type: 'slide';
    showTitle: boolean;
    transition: SlideTransition;
    ts: HLC;
};

export const defaultSlideDeckMeta = (ts: HLC): SlideDeckMeta => ({
    type: 'slide_deck',
    width: 1920,
    height: 1080,
    footer: 'slide-number',
    ts,
});

export const defaultSlideMeta = (ts: HLC): SlideMeta => ({
    type: 'slide',
    showTitle: true,
    transition: 'none',
    ts,
});

export const isSlideDeckBlock = (meta: {type?: unknown}): meta is SlideDeckMeta =>
    meta.type === 'slide_deck';

export const isSlideBlock = (meta: {type?: unknown}): meta is SlideMeta => meta.type === 'slide';

export const isSlideTransition = (value: unknown): value is SlideTransition =>
    value === 'none' || value === 'fade' || value === 'slide';

export const isSlideDeckFooterMode = (value: unknown): value is SlideDeckFooterMode =>
    value === 'none' ||
    value === 'deck-title' ||
    value === 'slide-number' ||
    value === 'deck-title-and-slide-number';

export const MIN_SLIDE_DECK_ASPECT_RATIO = 1 / 4;
export const MAX_SLIDE_DECK_ASPECT_RATIO = 4;

export const slideDeckAspectRatioIsValid = (width: number, height: number): boolean => {
    const ratio = width / height;
    return ratio >= MIN_SLIDE_DECK_ASPECT_RATIO && ratio <= MAX_SLIDE_DECK_ASPECT_RATIO;
};

export const normalizeSlideDeckSize = (
    width: number,
    height: number,
): {width: number; height: number} => {
    const normalizedHeight = Math.max(1, Math.round(Number.isFinite(height) ? height : 1));
    const roundedWidth = Math.max(1, Math.round(Number.isFinite(width) ? width : 1));
    const minWidth = Math.max(1, Math.ceil(normalizedHeight * MIN_SLIDE_DECK_ASPECT_RATIO));
    const maxWidth = Math.max(minWidth, Math.floor(normalizedHeight * MAX_SLIDE_DECK_ASPECT_RATIO));
    return {
        width: Math.min(maxWidth, Math.max(minWidth, roundedWidth)),
        height: normalizedHeight,
    };
};

export const normalizeSlideHexColor = (value: string): string | null => {
    const trimmed = value.trim();
    if (/^#[0-9a-fA-F]{3}$/.test(trimmed) || /^#[0-9a-fA-F]{6}$/.test(trimmed)) {
        return trimmed.toLowerCase();
    }
    return null;
};

export const isSlideHexColor = (value: unknown): value is string =>
    typeof value === 'string' && normalizeSlideHexColor(value) !== null;
