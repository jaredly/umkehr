import type {HLC} from '../../block-crdt/types.js';

export type CodePreviewKind = 'mermaid' | 'vega-lite';

export type CodeBlockMeta = {
    type: 'code';
    language: string;
    preview?: CodePreviewKind;
    ts: HLC;
};

export const CODE_PREVIEW_LANGUAGES: Record<CodePreviewKind, string> = {
    mermaid: 'mermaid',
    'vega-lite': 'vega-lite',
};

export const codePreviewKindForLanguage = (language: string): CodePreviewKind | null => {
    const normalized = language.trim().toLowerCase();
    if (normalized === 'mermaid') return 'mermaid';
    if (normalized === 'vega-lite' || normalized === 'vegalite') return 'vega-lite';
    return null;
};

export const isPreviewableCodeMeta = (
    meta: {type?: unknown; language?: unknown; preview?: unknown},
): meta is CodeBlockMeta & {preview: CodePreviewKind} =>
    meta.type === 'code' &&
    typeof meta.language === 'string' &&
    !!meta.preview &&
    codePreviewKindForLanguage(meta.language) === meta.preview;

export const codeMetaWithPreviewForLanguage = (
    meta: CodeBlockMeta,
    enabled: boolean,
): CodeBlockMeta => {
    const preview = codePreviewKindForLanguage(meta.language);
    if (!enabled || !preview) {
        const {preview: _preview, ...rest} = meta;
        return rest;
    }
    return {...meta, language: CODE_PREVIEW_LANGUAGES[preview], preview};
};
