import type {RichBlockMeta} from '../blockMeta.js';
import type {BlockEditorBlockRenderer, BlockEditorRenderedBlockNode} from './types.js';

type PollNode = BlockEditorRenderedBlockNode<RichBlockMeta>;
type PollOptionView = {id: string; label: string; archived?: boolean};
type MatrixPollView = {rows: PollOptionView[]; columns: PollOptionView[]};
type PollEditorMode = 'view' | 'edit';

export const pollBlockRenderer: BlockEditorBlockRenderer<RichBlockMeta> = {
    id: 'render:poll',
    blockType: 'poll',
    children: 'renderer',
    render(node, context) {
        const meta = node.block.block.meta;
        if (meta.type !== 'poll') return null;
        const editorMode = pollEditorMode(context.polls.modeForBlock(node.id));
        const isChildBackedPoll = meta.kind === 'children' || meta.kind === 'matrix';
        return (
            <div className="renderTreeBranch">
                {context.blocks.renderEditableBlock(node, {
                    pollOptions: childPollOptionsForNode(node),
                    matrixPoll: matrixPollViewForNode(node),
                    pollEditorMode: editorMode,
                    onSetPollEditorMode: (mode) => context.polls.setModeForBlock(node.id, mode),
                })}
                {!isChildBackedPoll || editorMode === 'edit' ? context.blocks.renderChildren(node) : null}
            </div>
        );
    },
};

const pollEditorMode = (value: string): PollEditorMode => (value === 'edit' ? 'edit' : 'view');

const blockPlainText = (node: PollNode): string => node.block.runs.map((run) => run.text).join('');

const childPollOptionsForNode = (node: PollNode): PollOptionView[] =>
    node.children.map((child) => ({
        id: child.id,
        label: blockPlainText(child) || 'Untitled option',
    }));

const matrixPollViewForNode = (node: PollNode): MatrixPollView => {
    const [rowGroup, columnGroup] = node.children;
    return {
        rows: (rowGroup?.children ?? []).map((row) => ({
            id: row.id,
            label: blockPlainText(row) || 'Untitled row',
        })),
        columns: (columnGroup?.children ?? []).map((column) => ({
            id: column.id,
            label: blockPlainText(column) || 'Untitled column',
        })),
    };
};
