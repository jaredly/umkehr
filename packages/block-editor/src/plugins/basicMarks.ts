import type {RichBlockMeta} from '../blockMeta.js';

import type {
    BlockEditorClipboardMarkHook,
    BlockEditorInlineMarkSpec,
    BlockEditorInlineRenderer,
    BlockEditorPlugin,
    BlockEditorToolbarItemSpec,
} from './types.js';
import {bundledPluginStyle} from './pluginStyles.js';
import {booleanMarkToggleCommand} from './inlineCommandHandlers.js';

export type {BooleanInlineMark} from '../inlineMarks.js';

export const basicMarkIds = ['bold', 'italic', 'strikethrough', 'underline'] as const;

export type BasicMarkId = (typeof basicMarkIds)[number];

function basicMarkLabel(id: BasicMarkId): string {
    switch (id) {
        case 'bold':
            return 'Bold';
        case 'italic':
            return 'Italic';
        case 'strikethrough':
            return 'Strikethrough';
        case 'underline':
            return 'Underline';
    }
}

export const basicMarkSpecs: readonly BlockEditorInlineMarkSpec[] = basicMarkIds.map((id) => ({
    id,
    label: basicMarkLabel(id),
}));

export const basicMarkToolbarItems: readonly BlockEditorToolbarItemSpec[] = [
    {id: 'mark:bold', group: 'Inline marks', label: 'Bold', commandId: 'mark:bold', order: 2},
    {id: 'mark:italic', group: 'Inline marks', label: 'Italic', commandId: 'mark:italic', order: 3},
    {
        id: 'mark:strikethrough',
        group: 'Inline marks',
        label: 'Strikethrough',
        commandId: 'mark:strikethrough',
        order: 4,
    },
    {id: 'mark:underline', group: 'Inline marks', label: 'Underline', commandId: 'mark:underline', order: 5},
];

export const basicMarkRenderers: readonly BlockEditorInlineRenderer<RichBlockMeta>[] = basicMarkIds.map((id) => ({
    id: `render:${id}`,
    markType: id,
    order: 10,
    decorate: (chunk) => {
        if (!chunk.run.marks[id]) return;
        return {classNames: [`mark${capitalize(id)}`]};
    },
}));

const basicMarkClipboardHooks: readonly BlockEditorClipboardMarkHook<RichBlockMeta>[] = basicMarkIds.map((type) => ({
    id: `clipboard:mark:${type}`,
    type,
    markType: type,
    order: htmlMarkOrder(type),
    serialize({run, startOffset, endOffset}) {
        return run.marks[type] === true ? {type, startOffset, endOffset} : null;
    },
    validate: (mark) => mark.data === undefined || mark.data === true,
    dataForPaste: () => undefined,
    wrapHtml({html}) {
        if (type === 'bold') return `<strong>${html}</strong>`;
        if (type === 'italic') return `<em>${html}</em>`;
        if (type === 'strikethrough') return `<s>${html}</s>`;
        return `<u>${html}</u>`;
    },
}));

export const basicMarksPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'basic-marks',
    marks: basicMarkSpecs,
    toolbarItems: basicMarkToolbarItems,
    commands: basicMarkIds.map((id) => booleanMarkToggleCommand(`mark:${id}`, id)),
    inlineRenderers: basicMarkRenderers,
    clipboard: [{id: 'clipboard:basic-marks', marks: basicMarkClipboardHooks}],
    styles: [bundledPluginStyle('basic-marks', 'basicMarks.css', 10)],
};

const capitalize = (value: string): string => value.slice(0, 1).toUpperCase() + value.slice(1);

function htmlMarkOrder(type: BasicMarkId): number {
    if (type === 'strikethrough') return 4;
    if (type === 'underline') return 5;
    if (type === 'italic') return 6;
    return 7;
}
