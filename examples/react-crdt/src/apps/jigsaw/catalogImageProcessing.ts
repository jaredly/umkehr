import {
    jigsawImageTargetMaxEdgeForBoard,
    normalizedJigsawImageTargetMaxEdge,
    processedJigsawImageSize,
    type JigsawBoardOptions,
    type JigsawImageArtifact,
} from './model';
import {
    errorMessage,
    processJigsawImageDataUrl,
} from './jigsawImageProcessing';
import type {PuzzleCatalogImage, PuzzleCatalogImageVariant} from './catalogImages';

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
    const variant = catalogImageVariantForBoardOptions(image, options);
    return processedJigsawImageSize(
        {width: variant.width, height: variant.height},
        options.type === 'voronoi' ? options.surface : 'plane',
        variant.targetMaxEdge,
    );
}

export function catalogImageVariantForTargetMaxEdge(
    image: PuzzleCatalogImage,
    targetMaxEdge: number,
): PuzzleCatalogImageVariant {
    const target = normalizedJigsawImageTargetMaxEdge(targetMaxEdge);
    const sorted = [...image.variants].sort((a, b) => a.targetMaxEdge - b.targetMaxEdge);
    return sorted.find((variant) => variant.targetMaxEdge >= target) ?? sorted[sorted.length - 1] ?? {
        targetMaxEdge: target,
        url: image.thumbnailUrl,
        width: image.thumbnailWidth,
        height: image.thumbnailHeight,
    };
}

export function catalogImageErrorMessage(error: unknown) {
    return errorMessage(error);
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
        reader.onerror = () => reject(reader.error ?? new Error('Could not read the catalog image.'));
        reader.readAsDataURL(blob);
    });
}
