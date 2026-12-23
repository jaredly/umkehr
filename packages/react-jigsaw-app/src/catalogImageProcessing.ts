import {
    defaultMonotileJigsawBoardOptions,
    defaultTessellatedJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    jigsawContentImageSizeForArtifact,
    jigsawImageTargetMaxEdgeForBoard,
    jigsawMobiusOrientationForImageArtifact,
    normalizedJigsawImageTargetMaxEdge,
    processedJigsawImageSize,
    type JigsawBoardOptions,
    type JigsawImageArtifact,
} from './model.js';
import {errorMessage, processJigsawImageDataUrl} from './jigsawImageProcessing.js';
import type {PuzzleCatalogImage, PuzzleCatalogImageVariant} from './catalogImages.js';

export async function processPuzzleCatalogImage(
    image: PuzzleCatalogImage,
    options: JigsawBoardOptions,
): Promise<JigsawImageArtifact> {
    const variant = catalogImageVariantForBoardOptions(image, options);
    const response = await fetch(variant.url);
    if (!response.ok) {
        throw new Error(`Could not download ${image.title}.`);
    }
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) {
        throw new Error(`Catalog image ${image.title} did not return an image.`);
    }
    return processJigsawImageDataUrl(await blobToDataUrl(blob), options, {
        originalName: image.title,
        targetMaxEdge: variant.targetMaxEdge,
        catalogAttribution: {
            title: image.title,
            credit: image.credit,
            license: image.license,
            sourceUrl: image.sourceUrl,
        },
    });
}

export function catalogImageVariantForBoardOptions(
    image: PuzzleCatalogImage,
    options: JigsawBoardOptions,
) {
    return catalogImageVariantForTargetMaxEdge(image, jigsawImageTargetMaxEdgeForBoard(options));
}

export function catalogImageSizeForBoardOptions(
    image: PuzzleCatalogImage,
    options: JigsawBoardOptions,
) {
    return boardOptionsForCatalogImage(image, options).imageSize;
}

export function boardOptionsForCatalogImage(
    image: PuzzleCatalogImage,
    options: JigsawBoardOptions,
): JigsawBoardOptions {
    let resolved = boardOptionsForCatalogImageOnce(image, options);
    for (let attempt = 0; attempt < 4; attempt++) {
        const next = boardOptionsForCatalogImageOnce(image, resolved);
        if (sameCatalogBoardImageOptions(resolved, next)) return next;
        resolved = next;
    }
    return resolved;
}

export function boardOptionsForStockImage(options: JigsawBoardOptions): JigsawBoardOptions {
    const {image: _image, imageName: _imageName, ...coreOptions} = options;
    return {
        ...coreOptions,
        imageSize:
            options.type === 'monotile'
                ? defaultMonotileJigsawBoardOptions().imageSize
                : options.type === 'tessellated'
                  ? defaultTessellatedJigsawBoardOptions(options.tileShape).imageSize
                  : defaultVoronoiJigsawBoardOptions().imageSize,
    } as JigsawBoardOptions;
}

export function catalogImageVariantForTargetMaxEdge(
    image: PuzzleCatalogImage,
    targetMaxEdge: number,
): PuzzleCatalogImageVariant {
    const target = normalizedJigsawImageTargetMaxEdge(targetMaxEdge);
    const sorted = [...image.variants].sort((a, b) => a.targetMaxEdge - b.targetMaxEdge);
    return (
        sorted.find((variant) => variant.targetMaxEdge >= target) ??
        sorted[sorted.length - 1] ?? {
            targetMaxEdge: target,
            url: image.thumbnailUrl,
            width: image.thumbnailWidth,
            height: image.thumbnailHeight,
        }
    );
}

export function catalogImageErrorMessage(error: unknown) {
    return errorMessage(error);
}

function boardOptionsForCatalogImageOnce(
    image: PuzzleCatalogImage,
    options: JigsawBoardOptions,
): JigsawBoardOptions {
    const processed = processedCatalogImageSizeForBoardOptions(image, options);
    const optionsForImage =
        options.type === 'voronoi' && options.surface === 'mobius'
            ? {
                  ...options,
                  mobiusOrientation:
                      jigsawMobiusOrientationForImageArtifact(processed, options) ??
                      options.mobiusOrientation,
              }
            : options;
    return {
        ...optionsForImage,
        imageName: image.title,
        imageSize: jigsawContentImageSizeForArtifact(processed, optionsForImage),
    } as JigsawBoardOptions;
}

function processedCatalogImageSizeForBoardOptions(
    image: PuzzleCatalogImage,
    options: JigsawBoardOptions,
) {
    const variant = catalogImageVariantForBoardOptions(image, options);
    return processedJigsawImageSize(
        {width: variant.width, height: variant.height},
        options.type === 'voronoi' ? options.surface : 'plane',
        variant.targetMaxEdge,
    );
}

function sameCatalogBoardImageOptions(a: JigsawBoardOptions, b: JigsawBoardOptions) {
    return (
        a.imageSize.width === b.imageSize.width &&
        a.imageSize.height === b.imageSize.height &&
        (a.type !== 'voronoi' ||
            b.type !== 'voronoi' ||
            a.mobiusOrientation === b.mobiusOrientation)
    );
}

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') {
                resolve(reader.result);
                return;
            }
            reject(new Error('Could not read the catalog image.'));
        };
        reader.onerror = () =>
            reject(reader.error ?? new Error('Could not read the catalog image.'));
        reader.readAsDataURL(blob);
    });
}
