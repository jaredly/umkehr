import type {BlockStyle} from '@umkehr/block-crdt';
import {
    blockLayoutDimsValue,
    blockZIndexValue,
    richBlockStyleValue,
    type BlockLayoutDims,
    type RichBlockTextStyleAttribute,
} from './blockStyle.js';

export function BlockStyleControls({
    style,
    onSetBlockStyle,
}: {
    style?: BlockStyle;
    onSetBlockStyle(attribute: RichBlockTextStyleAttribute, value: string | null): void;
}) {
    return (
        <>
            <label className="blockOptionsField">
                <span>Text</span>
                <input
                    className="blockOptionsText"
                    value={richBlockStyleValue(style, 'color') ?? ''}
                    placeholder="default"
                    aria-label="Block text color"
                    onChange={(event) => onSetBlockStyle('color', event.currentTarget.value || null)}
                />
            </label>
            <label className="blockOptionsField">
                <span>Background</span>
                <input
                    className="blockOptionsText"
                    value={richBlockStyleValue(style, 'background-color') ?? ''}
                    placeholder="default"
                    aria-label="Block background color"
                    onChange={(event) => onSetBlockStyle('background-color', event.currentTarget.value || null)}
                />
            </label>
            <label className="blockOptionsField">
                <span>Size</span>
                <select
                    className="blockOptionsSelect"
                    value={richBlockStyleValue(style, 'font-size') ?? ''}
                    aria-label="Block font size"
                    onChange={(event) => onSetBlockStyle('font-size', event.currentTarget.value || null)}
                >
                    <option value="">Default</option>
                    <option value="xsmall">Extra small</option>
                    <option value="small">Small</option>
                    <option value="normal">Normal</option>
                    <option value="large">Large</option>
                    <option value="xlarge">Extra large</option>
                </select>
            </label>
            <label className="blockOptionsField">
                <span>Padding</span>
                <select
                    className="blockOptionsSelect"
                    value={richBlockStyleValue(style, 'padding') ?? ''}
                    aria-label="Block padding"
                    onChange={(event) => onSetBlockStyle('padding', event.currentTarget.value || null)}
                >
                    <option value="">Default</option>
                    <option value="xsmall">Extra small</option>
                    <option value="small">Small</option>
                    <option value="normal">Normal</option>
                    <option value="large">Large</option>
                    <option value="xlarge">Extra large</option>
                </select>
            </label>
        </>
    );
}

export function BlockLayoutControls({
    style,
    onEnableLayout,
    onSetLayoutDims,
    onPatchLayoutDims,
    onSetZIndex,
}: {
    style?: BlockStyle;
    onEnableLayout(): void;
    onSetLayoutDims(dims: BlockLayoutDims | null): void;
    onPatchLayoutDims(patch: Partial<BlockLayoutDims>): void;
    onSetZIndex(zIndex: number | null): void;
}) {
    const dims = blockLayoutDimsValue(style);
    const zIndex = blockZIndexValue(style);
    if (!dims) {
        return (
            <button
                type="button"
                className="blockOptionsAction"
                onClick={onEnableLayout}
            >
                Enable positioning
            </button>
        );
    }
    return (
        <>
            <div className="blockOptionsNumberRow">
                <NumberField
                    label="Left"
                    value={dims.left}
                    onChange={(value) => {
                        if (value !== null) onPatchLayoutDims({left: value});
                    }}
                />
                <NumberField
                    label="Top"
                    value={dims.top}
                    onChange={(value) => {
                        if (value !== null) onPatchLayoutDims({top: value});
                    }}
                />
            </div>
            <div className="blockOptionsNumberRow">
                <NumberField
                    label="Width"
                    value={dims.width ?? null}
                    optional
                    onChange={(value) => onPatchLayoutDims({width: value ?? undefined})}
                />
                <NumberField
                    label="Height"
                    value={dims.height ?? null}
                    optional
                    onChange={(value) => onPatchLayoutDims({height: value ?? undefined})}
                />
            </div>
            <NumberField
                label="Z"
                value={zIndex}
                optional
                step={1}
                onChange={(value) => onSetZIndex(value)}
            />
            <button
                type="button"
                className="blockOptionsAction"
                onClick={() => onSetLayoutDims(null)}
            >
                Clear positioning
            </button>
        </>
    );
}

function NumberField({
    label,
    value,
    optional = false,
    step,
    onChange,
}: {
    label: string;
    value: number | null;
    optional?: boolean;
    step?: number;
    onChange(value: number | null): void;
}) {
    return (
        <label className="blockOptionsField">
            <span>{label}</span>
            <input
                className="blockOptionsNumber"
                type="number"
                step={step ?? 'any'}
                value={value ?? ''}
                placeholder={optional ? 'auto' : undefined}
                aria-label={`Block ${label.toLowerCase()}`}
                onChange={(event) => {
                    const raw = event.currentTarget.value;
                    if (!raw) {
                        if (optional) onChange(null);
                        return;
                    }
                    const next = Number(raw);
                    if (Number.isFinite(next)) onChange(next);
                }}
            />
        </label>
    );
}
