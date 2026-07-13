import {codePreviewRendererForLanguage} from '../codePreviewRegistry.js';
import type {RichBlockMeta} from '../blockMeta.js';
import type {BlockEditorOptionPanelSpec} from './types.js';

export const codeOptionPanel: BlockEditorOptionPanelSpec<RichBlockMeta> = {
    id: 'options:code',
    blockType: 'code',
    label: 'Code block options',
    render(block, context) {
        const meta = block.meta;
        if (meta.type !== 'code') return null;
        const previewRenderer = codePreviewRendererForLanguage(context.registry, meta.language);
        return (
            <>
                <input
                    className="codeLanguage"
                    value={meta.language}
                    placeholder="plain"
                    aria-label="Code language"
                    onChange={(event) =>
                        context.dispatch({
                            id: 'code:set-language',
                            payload: {blockId: context.blockId, language: event.currentTarget.value},
                        })
                    }
                />
                {previewRenderer ? (
                    <label className="blockOptionsToggle">
                        <input
                            type="checkbox"
                            checked={meta.preview === previewRenderer.previewKind}
                            aria-label="Preview code"
                            onChange={(event) =>
                                context.dispatch({
                                    id: 'code:set-preview',
                                    payload: {blockId: context.blockId, enabled: event.currentTarget.checked},
                                })
                            }
                        />
                        Preview
                    </label>
                ) : null}
            </>
        );
    },
};
