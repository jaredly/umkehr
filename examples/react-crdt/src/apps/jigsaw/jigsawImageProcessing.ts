import {
    DEFAULT_JIGSAW_PIECE_COUNT,
    processedJigsawImageSize,
    type JigsawBoardOptions,
    type JigsawGenerationType,
    type JigsawImageArtifact,
    type JigsawPieceCount,
    type JigsawSurface,
} from './model';

export const maxJigsawUploadBytes = 20 * 1024 * 1024;

const processedImageQuality = 0.78;

export async function processJigsawImageFile(
    file: File,
    optionsOrPieceCount: JigsawBoardOptions | JigsawPieceCount,
    surface?: JigsawSurface,
): Promise<JigsawImageArtifact> {
    return processJigsawImageDataUrl(await readFileAsDataUrl(file), optionsOrPieceCount, surface, {
        originalName: normalizedFileName(file.name),
    });
}

export async function processJigsawImageDataUrl(
    dataUrl: string,
    optionsOrPieceCount: JigsawBoardOptions | JigsawPieceCount,
    surface?: JigsawSurface,
    options: {
        originalName?: string;
        catalogAttribution?: JigsawImageArtifact['catalogAttribution'];
    } = {},
): Promise<JigsawImageArtifact> {
    const image = await loadImage(dataUrl);
    const boardOptions = typeof optionsOrPieceCount === 'number' ? null : optionsOrPieceCount;
    const effectiveSurface =
        typeof optionsOrPieceCount === 'number'
            ? surface
            : optionsOrPieceCount.type === 'voronoi'
              ? optionsOrPieceCount.surface
              : 'plane';
    const size = processedJigsawImageSize(
        {
            width: image.naturalWidth || image.width,
            height: image.naturalHeight || image.height,
        },
        typeof optionsOrPieceCount === 'number' ? optionsOrPieceCount : DEFAULT_JIGSAW_PIECE_COUNT,
        effectiveSurface,
    );
    const margin = boardOptions && effectiveSurface !== 'torus'
        ? Math.max(0, Math.round(boardOptions.margin.width))
        : 0;
    const canvasSize = processedCanvasSize(size, margin, boardOptions);
    const canvas = document.createElement('canvas');
    canvas.width = canvasSize.width;
    canvas.height = canvasSize.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not process that image.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    if (margin > 0 && boardOptions) {
        context.fillStyle = boardOptions.margin.color;
        context.fillRect(0, 0, canvas.width, canvas.height);
    }
    drawProcessedImage(context, image, size, margin, boardOptions);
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

function processedCanvasSize(
    size: {width: number; height: number},
    margin: number,
    options: JigsawBoardOptions | null,
) {
    if (!options || margin <= 0) return size;
    if (options.type === 'voronoi' && options.surface === 'mobius') {
        return options.mobiusOrientation === 'vertical'
            ? {width: size.width, height: size.height + margin * 4}
            : {width: size.width, height: size.height + margin * 2};
    }
    return {width: size.width + margin * 2, height: size.height + margin * 2};
}

function drawProcessedImage(
    context: CanvasRenderingContext2D,
    image: HTMLImageElement,
    size: {width: number; height: number},
    margin: number,
    options: JigsawBoardOptions | null,
) {
    if (!options || margin <= 0) {
        context.drawImage(image, 0, 0, size.width, size.height);
        return;
    }
    if (options.type === 'voronoi' && options.surface === 'mobius' && options.mobiusOrientation === 'vertical') {
        const sourceHalfHeight = image.height / 2;
        const targetHalfHeight = size.height / 2;
        context.drawImage(image, 0, 0, image.width, sourceHalfHeight, 0, margin, size.width, targetHalfHeight);
        context.drawImage(
            image,
            0,
            sourceHalfHeight,
            image.width,
            sourceHalfHeight,
            0,
            targetHalfHeight + margin * 3,
            size.width,
            targetHalfHeight,
        );
        return;
    }
    context.drawImage(image, options.type === 'voronoi' && options.surface === 'torus' ? 0 : margin, margin, size.width, size.height);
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
