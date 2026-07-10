export const wikimediaCatalogVariantTargetMaxEdges = [1440, 2200, 3000] as const;

export type WikimediaStockImageSource = {
    sourceUrl: string;
    fileTitle: string;
};

export function parseWikimediaStockImageSources(input: string): WikimediaStockImageSource[] {
    return input
        .split(/\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith('https://commons.wikimedia.org/wiki/File:'))
        .map((line) => {
            const [rawUrl] = line.split('|', 1);
            return {
                sourceUrl: rawUrl.trim(),
                fileTitle: commonsFileTitleFromUrl(rawUrl.trim()),
            };
        });
}

export function commonsFileTitleFromUrl(input: string) {
    const url = new URL(input);
    if (url.origin !== 'https://commons.wikimedia.org') {
        throw new Error(`Expected a Wikimedia Commons URL: ${input}`);
    }
    const match = url.pathname.match(/^\/wiki\/(File:.+)$/);
    if (!match) {
        throw new Error(`Expected a Commons File URL: ${input}`);
    }
    return decodeURIComponent(match[1]).replace(/_/g, ' ');
}

export function catalogImageIdFromTitle(title: string) {
    const withoutNamespace = title.replace(/^File:/i, '');
    const withoutExtension = withoutNamespace.replace(/\.[a-z0-9]+$/i, '');
    const slug = withoutExtension
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .replace(/-{2,}/g, '-')
        .slice(0, 80)
        .replace(/-+$/g, '');
    return slug || 'wikimedia-image';
}

export function requestWidthForTargetMaxEdge(
    original: {width: number; height: number},
    targetMaxEdge: number,
) {
    if (
        !Number.isFinite(original.width) ||
        !Number.isFinite(original.height) ||
        original.width <= 0 ||
        original.height <= 0 ||
        !Number.isFinite(targetMaxEdge) ||
        targetMaxEdge <= 0
    ) {
        throw new Error('Expected positive dimensions and target size.');
    }
    const scale = Math.min(1, targetMaxEdge / Math.max(original.width, original.height));
    return Math.max(1, Math.round(original.width * scale));
}

export function cleanWikimediaMetadataText(input: string | undefined) {
    if (!input) return '';
    return decodeHtmlEntities(input)
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function decodeHtmlEntities(input: string) {
    return input.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, body: string) => {
        if (body.startsWith('#x') || body.startsWith('#X')) {
            const value = Number.parseInt(body.slice(2), 16);
            return Number.isFinite(value) ? String.fromCodePoint(value) : entity;
        }
        if (body.startsWith('#')) {
            const value = Number.parseInt(body.slice(1), 10);
            return Number.isFinite(value) ? String.fromCodePoint(value) : entity;
        }
        switch (body.toLowerCase()) {
            case 'amp':
                return '&';
            case 'apos':
                return "'";
            case 'gt':
                return '>';
            case 'lt':
                return '<';
            case 'nbsp':
                return ' ';
            case 'quot':
                return '"';
            default:
                return entity;
        }
    });
}
