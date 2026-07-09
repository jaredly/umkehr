import type {BlockStyle} from '../block-crdt/types.js';
import {
    richBlockStyleValue,
    type RichBlockStyleAttribute,
} from './blockStyle.js';

export function BlockStyleControls({
    style,
    onSetBlockStyle,
}: {
    style?: BlockStyle;
    onSetBlockStyle(attribute: RichBlockStyleAttribute, value: string | null): void;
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
