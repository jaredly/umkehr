import type {RichBlockMeta} from '../blockMeta.js';
import type {ColumnsDisplayMode} from './columnsMeta.js';
import type {BlockEditorOptionPanelSpec} from './types.js';

export const columnsOptionPanel: BlockEditorOptionPanelSpec<RichBlockMeta> = {
    id: 'options:columns',
    blockType: 'columns',
    label: 'Columns block options',
    render(block, context) {
        const meta = block.meta;
        if (meta.type !== 'columns') return null;
        return (
            <label className="blockOptionsField">
                <span>Display</span>
                <select
                    className="blockOptionsSelect"
                    value={meta.display}
                    aria-label="Columns display"
                    onChange={(event) =>
                        context.dispatch({
                            id: 'columns:set-display',
                            payload: {
                                blockId: context.blockId,
                                display: event.currentTarget.value as ColumnsDisplayMode,
                            },
                        })
                    }
                >
                    <option value="blocks">Blocks</option>
                    <option value="cards">Cards</option>
                </select>
            </label>
        );
    },
};
