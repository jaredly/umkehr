export const jigsawPerformanceNames = {
    atlas: 'jigsaw:atlas-generation',
    atlasDraw: 'jigsaw:atlas-draw',
    atlasEncode: 'jigsaw:atlas-encode',
    atlasObjectUrl: 'jigsaw:atlas-object-url',
    atlasFirstPaint: 'jigsaw:atlas-first-paint',
    imageDecode: 'jigsaw:image-decode',
    sourceCanvas: 'jigsaw:source-canvas',
    persistenceLoad: 'jigsaw:persistence-load',
    persistenceSave: 'jigsaw:persistence-save',
} as const;

export function measureJigsawPerformance(
    name: (typeof jigsawPerformanceNames)[keyof typeof jigsawPerformanceNames],
    start: number,
    detail?: Record<string, unknown>,
) {
    if (typeof performance === 'undefined' || typeof performance.measure !== 'function') return;
    try {
        performance.measure(name, {start, end: performance.now(), detail});
    } catch {
        // User Timing is diagnostic only and must not affect gameplay or older test DOMs.
    }
}
