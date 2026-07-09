import {addSlide, convertBlockToSlide, convertBlockToSlideDeck, setBlockMeta} from '../blockCommands.js';
import {
    isSlideDeckFooterMode,
    isSlideTransition,
    normalizeSlideDeckSize,
    slideDeckAspectRatioIsValid,
    type RichBlockMeta,
    type SlideDeckFooterMode,
    type SlideTransition,
} from '../blockMeta.js';
import {focusPoint} from '../selectionModel.js';
import {replacePrimarySelection} from '../selectionSet.js';
import type {BlockEditorCommand, BlockEditorCommandSpec, BlockEditorPlugin} from './types.js';
import {blockClipboardHooks, simpleBlockClipboardHook} from './blockPluginUtils.js';
import {
    structuralBlockTypeSpec,
    structuralOptionPanels,
    structuralSlashCommands,
    structuralToolbarItems,
} from './structuralHelpers.js';
import {
    noStructuralChange,
    primitiveCommandContext,
    resolveRetainedEntrySelection,
    runSelectionCommandForPlugin,
} from './structuralCommandHandlers.js';
import {bundledPluginStyle} from './pluginStyles.js';
import {slideBlockRenderer, slideDeckBlockRenderer} from './slideRenderer.js';

type SlidesAddSlidePayload = {
    deckId: string;
    afterSlideId?: string;
};

type SlidesSetDeckSizePayload = {
    blockId: string;
    width: number;
    height: number;
};

type SlidesSetDeckFooterPayload = {
    blockId: string;
    footer: SlideDeckFooterMode;
};

type SlidesSetTitleVisibilityPayload = {
    blockId: string;
    showTitle: boolean;
};

type SlidesSetTransitionPayload = {
    blockId: string;
    transition: SlideTransition;
};

const slideDeckConvertCommand = (
    id: 'block-type:slide-deck' | 'slides:create-deck',
): BlockEditorCommandSpec<RichBlockMeta, BlockEditorCommand<typeof id, undefined>> => ({
    id,
    handle: (_command, context) => runSelectionCommandForPlugin(
        context,
        (working, entry, commandContext) =>
            convertBlockToSlideDeck(
                working,
                resolveRetainedEntrySelection(working, entry),
                commandContext,
            ),
    ),
});

const slideConvertCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'block-type:slide', undefined>
> = {
    id: 'block-type:slide',
    handle: (_command, context) => runSelectionCommandForPlugin(
        context,
        (working, entry, commandContext) =>
            convertBlockToSlide(
                working,
                resolveRetainedEntrySelection(working, entry),
                commandContext,
            ),
    ),
};

const slidesAddSlideCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'slides:add-slide', SlidesAddSlidePayload>
> = {
    id: 'slides:add-slide',
    handle: (command, context) => {
        const result = addSlide(
            context.state,
            command.payload.deckId,
            primitiveCommandContext(context),
            command.payload.afterSlideId
                ? {type: 'after', slideId: command.payload.afterSlideId}
                : {type: 'end'},
        );
        const nextSlideId = focusPoint(result.selection).blockId;
        return {
            state: result.state,
            ops: result.ops,
            selection: replacePrimarySelection(result.state, context.selection, result.selection),
            effects: [
                {
                    type: 'set-slide-deck-current-slide',
                    deckId: command.payload.deckId,
                    slideId: nextSlideId,
                },
            ],
        };
    },
};

const slidesSetDeckSizeCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'slides:set-deck-size', SlidesSetDeckSizePayload>
> = {
    id: 'slides:set-deck-size',
    handle: (command, context) => {
        const block = context.state.state.blocks[command.payload.blockId];
        if (!block || block.meta.type !== 'slide_deck' || !context.registry.optionPanels.has('slide_deck')) {
            return noStructuralChange(context);
        }
        const size = normalizeSlideDeckSize(command.payload.width, command.payload.height);
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...block.meta,
            width: size.width,
            height: size.height,
            ts: context.clock.nextTs(),
        });
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const slidesSetDeckFooterCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'slides:set-deck-footer', SlidesSetDeckFooterPayload>
> = {
    id: 'slides:set-deck-footer',
    handle: (command, context) => {
        const block = context.state.state.blocks[command.payload.blockId];
        if (!block || block.meta.type !== 'slide_deck' || !context.registry.optionPanels.has('slide_deck')) {
            return noStructuralChange(context);
        }
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...block.meta,
            footer: command.payload.footer,
            ts: context.clock.nextTs(),
        });
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const slidesSetTitleVisibilityCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'slides:set-title-visibility', SlidesSetTitleVisibilityPayload>
> = {
    id: 'slides:set-title-visibility',
    handle: (command, context) => {
        const block = context.state.state.blocks[command.payload.blockId];
        if (!block || block.meta.type !== 'slide' || !context.registry.optionPanels.has('slide')) {
            return noStructuralChange(context);
        }
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...block.meta,
            showTitle: command.payload.showTitle,
            ts: context.clock.nextTs(),
        });
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const slidesSetTransitionCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'slides:set-transition', SlidesSetTransitionPayload>
> = {
    id: 'slides:set-transition',
    handle: (command, context) => {
        const block = context.state.state.blocks[command.payload.blockId];
        if (!block || block.meta.type !== 'slide' || !context.registry.optionPanels.has('slide')) {
            return noStructuralChange(context);
        }
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...block.meta,
            transition: command.payload.transition,
            ts: context.clock.nextTs(),
        });
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

export const slidesPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'slides',
    blockTypes: [
        structuralBlockTypeSpec('slide_deck', (meta) =>
            typeof meta.width === 'number' &&
            typeof meta.height === 'number' &&
            slideDeckAspectRatioIsValid(meta.width, meta.height) &&
            isSlideDeckFooterMode(meta.footer),
        ),
        structuralBlockTypeSpec('slide', (meta) =>
            typeof meta.showTitle === 'boolean' && isSlideTransition(meta.transition),
        ),
    ],
    toolbarItems: structuralToolbarItems([
        {value: 'slide-deck', label: 'Slide deck'},
        {value: 'slide', label: 'Slide'},
    ]),
    slashCommands: structuralSlashCommands([
        {value: 'slide-deck', label: 'Slide deck', keywords: ['presentation', 'deck', 'slides']},
        {value: 'slide', label: 'Slide', keywords: ['presentation', 'deck']},
    ]),
    commands: [
        slideDeckConvertCommand('block-type:slide-deck'),
        slideDeckConvertCommand('slides:create-deck'),
        slideConvertCommand,
        slidesAddSlideCommand,
        slidesSetDeckSizeCommand,
        slidesSetDeckFooterCommand,
        slidesSetTitleVisibilityCommand,
        slidesSetTransitionCommand,
    ],
    blockRenderers: [slideDeckBlockRenderer, slideBlockRenderer],
    optionPanels: structuralOptionPanels([
        {id: 'slide-deck', blockType: 'slide_deck'},
        {id: 'slide', blockType: 'slide'},
    ]),
    clipboard: [
        blockClipboardHooks('clipboard:slides', [
            simpleBlockClipboardHook('slide_deck'),
            simpleBlockClipboardHook('slide'),
        ]),
    ],
    styles: [bundledPluginStyle('slides', 'slides.css', 170)],
};
