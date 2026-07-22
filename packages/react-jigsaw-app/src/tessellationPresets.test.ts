import {describe, expect, it} from 'vitest';
import {
    defaultJigsawTessellationPreset,
    isJigsawTessellationPreset,
    jigsawTessellationPresets,
    jigsawTessellationPresetsForShape,
} from './tessellationPresets.js';

describe('jigsaw tessellation presets', () => {
    it.each(['hex', 'square', 'rhombus'] as const)(
        'uses the %s catalog as the type and validation source',
        (shape) => {
            const presets = jigsawTessellationPresetsForShape(shape);
            expect(presets).toBe(jigsawTessellationPresets[shape]);
            expect(defaultJigsawTessellationPreset(shape)).toBe(presets[0]);
            expect(presets.length).toBeGreaterThan(0);
            for (const preset of presets) {
                expect(isJigsawTessellationPreset(shape, preset.id)).toBe(true);
            }
            expect(isJigsawTessellationPreset(shape, 'custom')).toBe(true);
            expect(isJigsawTessellationPreset(shape, 'not-in-the-catalog')).toBe(false);
        },
    );

    it('keeps path definitions independent between shapes', () => {
        expect(jigsawTessellationPresets.hex[0].paths).not.toBe(
            jigsawTessellationPresets.square[0].paths,
        );
        expect(jigsawTessellationPresets.square[0].paths).not.toBe(
            jigsawTessellationPresets.rhombus[0].paths,
        );
    });
});
