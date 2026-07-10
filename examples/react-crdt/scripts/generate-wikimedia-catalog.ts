import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {images} from '../src/apps/jigsaw/stockImages.ts';
import {
    catalogDifficultyForGeneratedEntry,
    catalogImageIdFromTitle,
    cleanWikimediaMetadataText,
    generatedWikimediaCatalogSource,
    parseGeneratedWikimediaCatalogSource,
    parseWikimediaStockImageSources,
    requestWidthForTargetMaxEdge,
    wikimediaCatalogVariantTargetMaxEdges,
    type WikimediaCatalogDifficulty,
    type GeneratedWikimediaCatalogEntryReference,
    type WikimediaStockImageSource,
} from '../src/apps/jigsaw/wikimediaCatalogGenerator.ts';

type WikimediaApiResponse = {
    error?: {code?: string; info?: string; lag?: number};
    normalized?: Array<{from: string; to: string}>;
    redirects?: Array<{from: string; to: string}>;
    query?: {
        pages?: WikimediaPage[];
    };
};

type WikimediaPage = {
    title: string;
    missing?: boolean;
    imageinfo?: WikimediaImageInfo[];
};

type WikimediaImageInfo = {
    size: number;
    width: number;
    height: number;
    thumburl?: string;
    thumbwidth?: number;
    thumbheight?: number;
    url: string;
    descriptionurl: string;
    mime: string;
    extmetadata?: Record<string, {value?: string}>;
};

type CatalogEntry = {
    id: string;
    difficulty: WikimediaCatalogDifficulty;
    title: string;
    credit: string;
    license: string;
    sourceUrl: string;
    thumbnailUrl: string;
    thumbnailWidth: number;
    thumbnailHeight: number;
    originalWidth: number;
    originalHeight: number;
    mimeType: string;
    variants: Array<{
        targetMaxEdge: number;
        url: string;
        width: number;
        height: number;
    }>;
};

const apiEndpoint = 'https://commons.wikimedia.org/w/api.php';
const userAgent = 'umkehr-react-crdt-wikimedia-catalog/1.0 (https://github.com/jaredly/umkehr)';
const metadataBatchSize = 25;
const thumbnailWidth = 320;
const requestDelayMs = 250;
const outputPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../src/apps/jigsaw/catalogImages.generated.ts',
);

if (import.meta.main) {
    await main();
}

async function main() {
    const sources = parseWikimediaStockImageSources(images);
    if (!sources.length) throw new Error('No Wikimedia Commons sources found.');

    const previousEntries = readExistingGeneratedCatalogEntries();
    const metadata = await fetchMetadata(sources);
    const ids = new Map<string, string>();
    const entries: CatalogEntry[] = [];

    for (const source of sources) {
        const page = metadata.get(source.fileTitle);
        if (!page) throw new Error(`No API page returned for ${source.fileTitle}`);
        const info = imageInfoForPage(page, source.fileTitle);
        const id = uniqueId(catalogImageIdFromTitle(page.title), page.title, ids);
        const original = {width: info.width, height: info.height};
        const variants = [];
        for (const targetMaxEdge of wikimediaCatalogVariantTargetMaxEdges) {
            const requestWidth = requestWidthForTargetMaxEdge(original, targetMaxEdge);
            const variantPage = await fetchSingleImageInfo(page.title, requestWidth, false);
            const variantInfo = imageInfoForPage(variantPage, page.title);
            variants.push({
                targetMaxEdge,
                url: variantInfo.thumburl ?? variantInfo.url,
                width: variantInfo.thumbwidth ?? variantInfo.width,
                height: variantInfo.thumbheight ?? variantInfo.height,
            });
        }
        const sourceUrl = info.descriptionurl || source.sourceUrl;
        entries.push({
            id,
            difficulty: catalogDifficultyForGeneratedEntry({id, sourceUrl}, previousEntries),
            title: metadataText(info, 'ObjectName') || fileTitleWithoutExtension(page.title),
            credit: metadataText(info, 'Attribution') || metadataText(info, 'Artist') || metadataText(info, 'Credit'),
            license: metadataText(info, 'LicenseShortName') || metadataText(info, 'UsageTerms'),
            sourceUrl,
            thumbnailUrl: info.thumburl ?? info.url,
            thumbnailWidth: info.thumbwidth ?? info.width,
            thumbnailHeight: info.thumbheight ?? info.height,
            originalWidth: info.width,
            originalHeight: info.height,
            mimeType: info.mime,
            variants,
        });
    }

    const invalid = entries.filter(
        (entry) =>
            !entry.title ||
            !entry.credit ||
            !entry.license ||
            !entry.sourceUrl ||
            !entry.thumbnailUrl ||
            entry.thumbnailWidth <= 0 ||
            entry.thumbnailHeight <= 0 ||
            entry.variants.some((variant) => !variant.url || variant.width <= 0 || variant.height <= 0),
    );
    if (invalid.length) {
        throw new Error(`Generated invalid catalog entries: ${invalid.map((entry) => entry.id).join(', ')}`);
    }

    mkdirSync(dirname(outputPath), {recursive: true});
    writeFileSync(outputPath, generatedWikimediaCatalogSource(entries));
    console.log(`Wrote ${entries.length} Wikimedia catalog images to ${outputPath}`);
}

function readExistingGeneratedCatalogEntries(): GeneratedWikimediaCatalogEntryReference[] {
    if (!existsSync(outputPath)) return [];
    return parseGeneratedWikimediaCatalogSource(readFileSync(outputPath, 'utf8'));
}

async function fetchMetadata(sources: WikimediaStockImageSource[]) {
    const result = new Map<string, WikimediaPage>();
    for (let index = 0; index < sources.length; index += metadataBatchSize) {
        const batch = sources.slice(index, index + metadataBatchSize);
        const response = await fetchApi({
            titles: batch.map((source) => source.fileTitle).join('|'),
            iiurlwidth: String(thumbnailWidth),
            iiprop: 'url|size|mime|extmetadata',
            iiextmetadatafilter:
                'Artist|LicenseShortName|UsageTerms|Attribution|ObjectName|Credit|ImageDescription|LicenseUrl',
            iiextmetadatalanguage: 'en',
        });
        const pages = response.query?.pages ?? [];
        const pageByTitle = new Map(pages.map((page) => [page.title, page]));
        const titleMap = responseTitleMap(response);
        for (const source of batch) {
            const resolvedTitle = titleMap.get(source.fileTitle) ?? source.fileTitle;
            const page = pageByTitle.get(resolvedTitle);
            if (!page) throw new Error(`Missing API response page for ${source.fileTitle}`);
            result.set(source.fileTitle, page);
        }
    }
    return result;
}

async function fetchSingleImageInfo(title: string, iiurlwidth: number, metadata: boolean) {
    const response = await fetchApi({
        titles: title,
        iiurlwidth: String(iiurlwidth),
        iiprop: metadata ? 'url|size|mime|extmetadata' : 'url|size|mime',
        ...(metadata
            ? {
                  iiextmetadatafilter:
                      'Artist|LicenseShortName|UsageTerms|Attribution|ObjectName|Credit|ImageDescription|LicenseUrl',
                  iiextmetadatalanguage: 'en',
              }
            : {}),
    });
    const page = response.query?.pages?.[0];
    if (!page) throw new Error(`Missing API response page for ${title}`);
    return page;
}

async function fetchApi(params: Record<string, string>, attempt = 1): Promise<WikimediaApiResponse> {
    await new Promise((resolve) => setTimeout(resolve, requestDelayMs));
    const url = new URL(apiEndpoint);
    url.searchParams.set('action', 'query');
    url.searchParams.set('format', 'json');
    url.searchParams.set('formatversion', '2');
    url.searchParams.set('redirects', '1');
    url.searchParams.set('prop', 'imageinfo');
    url.searchParams.set('iilimit', '1');
    url.searchParams.set('maxlag', '5');
    for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, value);
    }
    const response = await fetch(url, {
        headers: {
            'Api-User-Agent': userAgent,
            'User-Agent': userAgent,
        },
    });
    if (response.status === 429 && attempt < 6) {
        const retryAfter = Number(response.headers.get('retry-after'));
        const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : attempt * 2;
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        return fetchApi(params, attempt + 1);
    }
    if (!response.ok) {
        throw new Error(`Wikimedia API returned HTTP ${response.status} for ${params.titles}`);
    }
    const body = (await response.json()) as WikimediaApiResponse;
    if (body.error?.code === 'maxlag' && attempt < 5) {
        const seconds = typeof body.error.lag === 'number' ? Math.min(10, Math.max(1, body.error.lag)) : attempt;
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        return fetchApi(params, attempt + 1);
    }
    if (body.error) {
        throw new Error(`Wikimedia API error for ${params.titles}: ${body.error.info ?? body.error.code ?? 'unknown'}`);
    }
    return body;
}

function responseTitleMap(response: WikimediaApiResponse) {
    const normalized = new Map<string, string>();
    for (const item of response.normalized ?? []) {
        normalized.set(item.from, item.to);
    }
    const redirects = new Map<string, string>();
    for (const item of response.redirects ?? []) {
        redirects.set(item.from, item.to);
    }
    const result = new Map<string, string>();
    for (const page of response.query?.pages ?? []) {
        result.set(page.title, page.title);
    }
    for (const [from, to] of normalized) {
        result.set(from, redirects.get(to) ?? to);
    }
    for (const [from, to] of redirects) {
        result.set(from, to);
    }
    return result;
}

function imageInfoForPage(page: WikimediaPage, title: string) {
    if (page.missing) throw new Error(`Missing Commons file: ${title}`);
    const info = page.imageinfo?.[0];
    if (!info) throw new Error(`No imageinfo for Commons file: ${title}`);
    if (!info.mime.startsWith('image/')) throw new Error(`Commons file is not an image: ${title}`);
    return info;
}

function metadataText(info: WikimediaImageInfo, key: string) {
    return cleanWikimediaMetadataText(info.extmetadata?.[key]?.value);
}

function fileTitleWithoutExtension(title: string) {
    return title.replace(/^File:/i, '').replace(/\.[a-z0-9]+$/i, '');
}

function uniqueId(base: string, title: string, ids: Map<string, string>) {
    const existing = ids.get(base);
    if (!existing) {
        ids.set(base, title);
        return base;
    }
    if (existing === title) return base;
    const withHash = `${base}-${shortHash(title)}`;
    ids.set(withHash, title);
    return withHash;
}

function shortHash(input: string) {
    let hash = 2166136261;
    for (let index = 0; index < input.length; index++) {
        hash ^= input.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36).slice(0, 6);
}
