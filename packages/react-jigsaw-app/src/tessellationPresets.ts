import type {JigsawTessellatedShape, JigsawTessellationPaths} from '@umkehr/jigsaw';

type JigsawTessellationPresetConfig = {
    id: string;
    label: string;
    paths: JigsawTessellationPaths;
};

const straightPaths = (): JigsawTessellationPaths => ({red: 'M 0 0 L 1 0'});

export const jigsawTessellationPresets = {
    hex: [
        {
            id: 'beetles',
            label: 'Beetles',
            paths: {
                red: 'M 0 0 C 0 0 0.373485 -0.063058 0.512518 -0.257095 C 0.512518 -0.257095 0.546827 -0.104205 0.546827 -0.104205 C 0.546827 -0.104205 0.337571 0.081242 0.337571 0.081242 C 0.337571 0.081242 0.415586 0.458791 0.415586 0.458791 C 0.415586 0.458791 0.578762 0.468468 0.578762 0.468468 C 0.634936 0.058036 1 0 1 0',
            },
        },
        {
            id: 'sea-creatures',
            label: 'Sea Creatures',
            paths: {
                red: 'M 0 0 C 0 0 0.279122 -0.509581 0.467285 -0.509581 C 0.259578 -0.056377 1 0 1 0',
            },
        },
        {
            id: 'sheep',
            label: 'Sheep',
            paths: {
                red: 'M 0 0 C 0 0 0.208563 0.23784 0.289925 -0.002329 C 0.426668 0.046792 0.61896 -0.066859 0.490959 -0.205564 C 0.564439 -0.261212 0.499763 -0.322883 0.404059 -0.40662 C 0.499029 -0.40662 0.500369 -0.421259 0.497889 -0.496647 C 0.520176 -0.431155 0.570319 -0.330503 0.658018 -0.320445 C 0.624773 -0.233132 0.711097 -0.04371 0.816452 -0.109806 C 0.819693 0.186692 1 0 1 0',
            },
        },
        {
            id: 'snowflakes',
            label: 'Snowflakes',
            paths: {
                red: 'M 0 0 C 0 0 0.080962 0.005701 0.169816 0.005701 C 0.169816 0.005701 0.541715 -0.581055 0.541715 -0.581055 C 0.541715 -0.581055 0.624363 -0.431412 0.624363 -0.431412 C 0.624363 -0.431412 0.249237 0.16367 0.249237 0.16367 C 0.249237 0.16367 0.347428 0.31411 0.347428 0.31411 C 0.347428 0.31411 0.720709 -0.264963 0.720709 -0.264963 C 0.720709 -0.264963 0.807471 -0.125238 0.807471 -0.125238 C 0.807471 -0.125238 0.42284 0.466277 0.42284 0.466277 C 0.433154 0.472822 0.503253 0.620406 0.503253 0.620406 C 0.503253 0.620406 0.898594 -0.001433 0.898594 -0.001433 C 0.898594 -0.001433 1 0 1 0',
            },
        },
        {
            id: 'leaves',
            label: 'Leaves',
            paths: {
                red: 'M 0 0 C 0 0 0.373272 0.136191 0.491079 -0.397712 C 0.491079 -0.397712 0.524378 0.360019 0.524378 0.360019 C 0.524378 0.360019 1 0 1 0',
            },
        },
    ],
    square: [
        {id: 'beetles', label: 'Beetles', paths: straightPaths()},
        {id: 'snowflakes', label: 'Snowflakes', paths: straightPaths()},
        {id: 'leaves', label: 'Leaves', paths: straightPaths()},
    ],
    rhombus: [
        {id: 'beetles', label: 'Beetles', paths: straightPaths()},
        {id: 'snowflakes', label: 'Snowflakes', paths: straightPaths()},
        {id: 'leaves', label: 'Leaves', paths: straightPaths()},
    ],
} as const satisfies Record<JigsawTessellatedShape, readonly JigsawTessellationPresetConfig[]>;

export type JigsawTessellationPresetDefinition =
    (typeof jigsawTessellationPresets)[JigsawTessellatedShape][number];

type JigsawBuiltInTessellationPreset =
    (typeof jigsawTessellationPresets)[JigsawTessellatedShape][number]['id'];

export type JigsawTessellationPreset = JigsawBuiltInTessellationPreset | 'custom';

export function jigsawTessellationPresetsForShape<Shape extends JigsawTessellatedShape>(
    shape: Shape,
): (typeof jigsawTessellationPresets)[Shape] {
    return jigsawTessellationPresets[shape];
}

export function jigsawTessellationPreset(
    shape: JigsawTessellatedShape,
    id: string,
): JigsawTessellationPresetDefinition | undefined {
    const presets: readonly JigsawTessellationPresetDefinition[] =
        jigsawTessellationPresetsForShape(shape);
    return presets.find((preset) => preset.id === id);
}

export function defaultJigsawTessellationPreset(shape: JigsawTessellatedShape) {
    const preset = jigsawTessellationPresetsForShape(shape)[0];
    if (!preset) throw new Error(`No tessellation presets are configured for ${shape}.`);
    return preset;
}

export function isJigsawTessellationPreset(
    shape: JigsawTessellatedShape,
    input: unknown,
): input is JigsawTessellationPreset {
    return (
        input === 'custom' ||
        (typeof input === 'string' && jigsawTessellationPreset(shape, input) !== undefined)
    );
}

export function copyJigsawTessellationPaths(
    paths: JigsawTessellationPaths,
): JigsawTessellationPaths {
    return {...paths};
}
