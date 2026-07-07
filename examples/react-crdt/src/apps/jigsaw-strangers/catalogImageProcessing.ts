import {
    errorMessage,
    processJigsawImageDataUrl,
} from '../jigsaw/jigsawImageProcessing';
import type {JigsawImageArtifact, JigsawPieceCount, JigsawSurface} from '../jigsaw/model';
import type {PuzzleCatalogImage} from './catalogImages';

export async function processPuzzleCatalogImage(
    image: PuzzleCatalogImage,
    pieceCount: JigsawPieceCount,
    surface: JigsawSurface | undefined,
): Promise<JigsawImageArtifact> {
    const response = await fetch(image.imageUrl);
    if (!response.ok) {
        throw new Error(`Could not download ${image.title}.`);
    }
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) {
        throw new Error(`Catalog image ${image.title} did not return an image.`);
    }
    return processJigsawImageDataUrl(await blobToDataUrl(blob), pieceCount, surface, {
        originalName: image.title,
        catalogAttribution: {
            title: image.title,
            credit: image.credit,
            license: image.license,
            sourceUrl: image.sourceUrl,
        },
    });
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
