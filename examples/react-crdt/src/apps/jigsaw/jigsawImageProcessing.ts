import {
    processedJigsawImageSize,
    type JigsawGenerationType,
    type JigsawImageArtifact,
    type JigsawPieceCount,
    type JigsawSurface,
} from './model';

export const maxJigsawUploadBytes = 20 * 1024 * 1024;

const processedImageQuality = 0.78;

export async function processJigsawImageFile(
    file: File,
    pieceCount: JigsawPieceCount,
    surface: JigsawSurface | undefined,
): Promise<JigsawImageArtifact> {
    return processJigsawImageDataUrl(await readFileAsDataUrl(file), pieceCount, surface, {
        originalName: normalizedFileName(file.name),
    });
}

export async function processJigsawImageDataUrl(
    dataUrl: string,
    pieceCount: JigsawPieceCount,
    surface: JigsawSurface | undefined,
    options: {
        originalName?: string;
        catalogAttribution?: JigsawImageArtifact['catalogAttribution'];
    } = {},
): Promise<JigsawImageArtifact> {
    const image = await loadImage(dataUrl);
    const size = processedJigsawImageSize(
        {
            width: image.naturalWidth || image.width,
            height: image.naturalHeight || image.height,
        },
        pieceCount,
        surface,
    );
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not process that image.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, size.width, size.height);
    const encoded = encodeCanvas(canvas);
    return {
        id: 'image',
        mimeType: encoded.mimeType,
        dataUrl: encoded.dataUrl,
        width: size.width,
        height: size.height,
        ...(options.originalName ? {originalName: options.originalName} : {}),
        ...(options.catalogAttribution ? {catalogAttribution: options.catalogAttribution} : {}),
    };
}

export function errorMessage(error: unknown) {
    return error instanceof Error && error.message ? error.message : 'Could not process that image.';
}

export function normalizedFileName(name: string) {
    const clean = name.split(/[\\/]/).pop()?.trim();
    return clean || undefined;
}

export function isJigsawGenerationType(input: unknown): input is JigsawGenerationType {
    return input === 'rectangular' || input === 'voronoi' || input === 'hat' || input === 'hex';
}

export function isPlaneOnlyJigsawGenerationType(input: unknown) {
    return input === 'hat' || input === 'hex';
}

export function isFile(input: unknown): input is File {
    return typeof File !== 'undefined' && input instanceof File;
}

function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') {
                resolve(reader.result);
                return;
            }
            reject(new Error('Could not read that image.'));
        };
        reader.onerror = () => reject(reader.error ?? new Error('Could not read that image.'));
        reader.readAsDataURL(file);
    });
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Could not decode that image.'));
        image.src = dataUrl;
    });
}

function encodeCanvas(canvas: HTMLCanvasElement): {mimeType: 'image/webp' | 'image/jpeg'; dataUrl: string} {
    const webp = canvas.toDataURL('image/webp', processedImageQuality);
    if (webp.startsWith('data:image/webp;base64,')) return {mimeType: 'image/webp', dataUrl: webp};
    return {
        mimeType: 'image/jpeg',
        dataUrl: canvas.toDataURL('image/jpeg', processedImageQuality),
    };
}
