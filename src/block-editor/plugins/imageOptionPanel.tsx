import type {RichBlockMeta} from '../blockMeta.js';
import type {ImagePresentationSize} from './imagesMeta.js';
import type {BlockEditorOptionPanelSpec} from './types.js';

export const imageOptionPanel: BlockEditorOptionPanelSpec<RichBlockMeta> = {
    id: 'options:image',
    blockType: 'image',
    label: 'Image block options',
    render(block, context) {
        const meta = block.meta;
        if (meta.type !== 'image') return null;
        return (
            <label className="blockOptionsField">
                <span>Size</span>
                <select
                    className="blockOptionsSelect"
                    value={meta.size}
                    aria-label="Image size"
                    onChange={(event) =>
                        context.dispatch({
                            id: 'image:set-size',
                            payload: {
                                blockId: context.blockId,
                                size: event.currentTarget.value as ImagePresentationSize,
                            },
                        })
                    }
                >
                    <option value="small">Small</option>
                    <option value="medium">Medium</option>
                    <option value="large">Large</option>
                    <option value="original">Original</option>
                </select>
            </label>
        );
    },
};
