import type {RichBlockMeta} from '../blockMeta.js';
import type {IngredientBlockMeta} from './ingredientsMeta.js';
import type {BlockEditorPlugin, BlockEditorToolbarItemSpec} from './types.js';
import {highlightIngredientLine} from '../ingredientHighlight.js';
import {blockClipboardHooks, editableBlockRenderer, simpleRichBlockTypeSpec, simpleBlockClipboardHook} from './blockPluginUtils.js';
import {blockSlashCommand, toolbarItem, withOrder} from './blockTypeMenu.js';
import {bundledPluginStyle} from './pluginStyles.js';

export {highlightIngredientLine} from '../ingredientHighlight.js';
export type {IngredientHighlightClassName, IngredientHighlightToken} from '../ingredientHighlight.js';
export type {IngredientBlockMeta} from './ingredientsMeta.js';

export const ingredientBlockTypeSpec = simpleRichBlockTypeSpec<IngredientBlockMeta>('recipe_ingredient', () => true);

export const ingredientToolbarItems: readonly BlockEditorToolbarItemSpec[] = withOrder([
    toolbarItem('block-type:recipe-ingredient', 'Block type', 'Ingredient line'),
]);

export const ingredientsPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'ingredients',
    blockTypes: [ingredientBlockTypeSpec],
    toolbarItems: ingredientToolbarItems,
    slashCommands: withOrder([
        blockSlashCommand('recipe-ingredient', 'Ingredient', ['ingredient', 'recipe', 'food', 'line']),
    ]),
    blockRenderers: [editableBlockRenderer('render:recipe-ingredient', 'recipe_ingredient')],
    clipboard: [
        blockClipboardHooks('clipboard:recipe-ingredient', [
            simpleBlockClipboardHook('recipe_ingredient', {
                htmlDecorations: ({fragment}) => highlightIngredientLine(fragment.text).map((token) => ({
                    startOffset: token.startOffset,
                    endOffset: token.endOffset,
                    type: token.className,
                })),
                wrapHtmlDecoration({html, decoration, marks}) {
                    if (
                        (decoration.type === 'ingredient-amount' || decoration.type === 'ingredient-unit') &&
                        !marks.some((mark) => mark.type === 'bold')
                    ) {
                        return `<strong>${html}</strong>`;
                    }
                    if (decoration.type === 'ingredient-prep' && !marks.some((mark) => mark.type === 'italic')) {
                        return `<em>${html}</em>`;
                    }
                    if (decoration.type === 'ingredient-name') {
                        return `<span style="color: #1e7f4f">${html}</span>`;
                    }
                    return html;
                },
            }),
        ]),
    ],
    styles: [bundledPluginStyle('ingredients', 'ingredients.css', 110)],
};
