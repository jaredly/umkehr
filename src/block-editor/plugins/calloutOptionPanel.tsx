import type {RichBlockMeta} from '../blockMeta.js';
import type {BlockEditorOptionPanelSpec} from './types.js';

export const calloutOptionPanel: BlockEditorOptionPanelSpec<RichBlockMeta> = {
    id: 'options:callout',
    blockType: 'callout',
    label: 'Callout block options',
    render(block, context) {
        const meta = block.meta;
        if (meta.type !== 'callout') return null;
        return (
            <label className="blockOptionsField">
                <span>Kind</span>
                <select
                    className="blockOptionsSelect"
                    value={meta.kind}
                    aria-label="Callout kind"
                    onChange={(event) =>
                        context.dispatch({
                            id: 'callout:set-kind',
                            payload: {blockId: context.blockId, kind: event.currentTarget.value},
                        })
                    }
                >
                    <option value="info">Info</option>
                    <option value="warning">Warning</option>
                    <option value="error">Error</option>
                </select>
            </label>
        );
    },
};
